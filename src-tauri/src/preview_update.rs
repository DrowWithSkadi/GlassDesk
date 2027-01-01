//! Standalone Windows Preview updates. Only consume completed prereleases
//! from the project repository. Stable releases use their own version scheme.
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read};
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use windows::core::HSTRING;
use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
use windows::Win32::Storage::FileSystem::MoveFileW;
use windows::Win32::System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE};

const REPO: &str = "DrowWithSkadi/GlassDesk";
const ASSET: &str = "GlassDesk-Preview.exe";
const LIMIT: u64 = 256 * 1024 * 1024;
const RESTART: &str = "--preview-updated";

pub fn build() -> Option<u64> {
    if !cfg!(debug_assertions) || !option_env!("GITHUB_REPOSITORY")?.eq_ignore_ascii_case(REPO) {
        return None;
    }
    option_env!("GITHUB_RUN_NUMBER")?.parse().ok().filter(|n| *n > 0)
}

#[derive(Clone, Debug)]
pub struct Release {
    pub number: u64,
    pub size: u64,
    digest: String,
}

impl Release {
    pub fn version(&self) -> String { format!("Preview {}", self.number) }
    fn url(number: u64) -> String {
        format!("https://github.com/{REPO}/releases/download/desktop-preview-{number}/{ASSET}")
    }
}

fn from_release(r: &Value) -> Option<Release> {
    if r["draft"] != false || r["prerelease"] != true || !r["published_at"].is_string() {
        return None;
    }
    let tag = r["tag_name"].as_str()?.strip_prefix("desktop-preview-")?;
    let number: u64 = tag.parse().ok()?;
    if number == 0 || number.to_string() != tag { return None; }
    let asset = r["assets"].as_array()?.iter().find(|a| a["name"] == ASSET)?;
    if asset["state"] != "uploaded" || asset["browser_download_url"].as_str()? != Release::url(number) {
        return None;
    }
    let size = asset["size"].as_u64()?;
    if !(2..=LIMIT).contains(&size) { return None; }
    let digest = asset["digest"].as_str()?.strip_prefix("sha256:")?;
    if digest.len() != 64 || !digest.bytes().all(|b| b.is_ascii_hexdigit()) { return None; }
    Some(Release { number, size, digest:digest.to_ascii_lowercase() })
}

fn latest(data: &[u8]) -> Option<Release> {
    let list: Vec<Value> = serde_json::from_slice(data).ok()?;
    list.iter().filter_map(from_release).max_by_key(|r| r.number)
}

fn curl() -> Option<Command> {
    // Don't resolve executables relative to the Downloads folder or load a curlrc.
    let system = PathBuf::from(std::env::var_os("SystemRoot")?).join("System32");
    let mut cmd = Command::new(system.join("curl.exe"));
    cmd.creation_flags(super::win::NO_WINDOW)
        .args(["-q", "-fsSL", "--proto", "=https", "--proto-redir", "=https",
            "--connect-timeout", "10", "--max-redirs", "5", "-A", "GlassDesk-Preview"])
        .stdin(Stdio::null()).stderr(Stdio::null());
    Some(cmd)
}

pub fn check() -> Option<Release> {
    let output = curl()?.args(["--max-time", "20", "--max-filesize", "2097152",
        "-H", "Accept: application/vnd.github+json"])
        .arg(format!("https://api.github.com/repos/{REPO}/releases?per_page=30"))
        .output().ok()?;
    if !output.status.success() { return None; }
    latest(&output.stdout)
}

fn file_hash(file: &mut File) -> io::Result<String> {
    let mut sha = Sha256::new();
    io::copy(file, &mut sha)?;
    Ok(format!("{:x}", sha.finalize()))
}

fn verified(path: &Path, release: &Release) -> bool {
    let Ok(mut f) = File::open(path) else { return false };
    if f.metadata().map(|m| m.len()).ok() != Some(release.size) { return false; }
    let mut magic = [0;2];
    if f.read_exact(&mut magic).is_err() || &magic != b"MZ" { return false; }
    let mut sha = Sha256::new();
    sha.update(magic);
    io::copy(&mut f, &mut sha).is_ok() && format!("{:x}",sha.finalize()) == release.digest
}

fn sibling(exe: &Path, pid: u32, kind: &str) -> PathBuf {
    let mut path = exe.as_os_str().to_os_string();
    path.push(format!(".gd-{pid}.{kind}"));
    path.into()
}

// Delete only a temporary file we created ourselves, including on early return.
struct Download(PathBuf);
impl Drop for Download {
    fn drop(&mut self) { let _ = fs::remove_file(&self.0); }
}

fn download(exe: &Path, release: &Release) -> Result<Download, &'static str> {
    let path = sibling(exe, std::process::id(), "part");
    let file = OpenOptions::new().write(true).create_new(true).open(&path)
        .map_err(|_| "Нет доступа к папке GlassDesk. Перемести приложение в папку с правом записи.")?;
    let staged = Download(path);
    let status = curl().ok_or("Не найден системный curl.exe.")?
        .args(["--max-time","300","--max-filesize"]).arg(release.size.to_string())
        .arg(Release::url(release.number)).stdout(Stdio::from(file)).status();
    if !status.is_ok_and(|s| s.success()) { return Err("Не удалось скачать обновление. Проверь подключение к интернету."); }
    if !verified(&staged.0,release) { return Err("Проверка размера или SHA-256 не пройдена. Обновление отменено."); }
    Ok(staged)
}

// Never overwrite an existing backup or a file that appeared during the swap.
fn move_file(from: &Path, to: &Path) -> io::Result<()> {
    unsafe { MoveFileW(&HSTRING::from(from.as_os_str()), &HSTRING::from(to.as_os_str())) }
        .map_err(io::Error::other)
}

fn swap_and_start(exe: &Path, staged: &Download, release: &Release,
                  start: impl FnOnce(&Path, u32, &str) -> io::Result<()>) -> Result<(), &'static str> {
    let pid = std::process::id();
    let backup = sibling(exe,pid,"previous");
    // Prevent writes to the validated file while renaming it (read + delete sharing).
    let _guard = OpenOptions::new().read(true).share_mode(1 | 4).open(&staged.0)
        .map_err(|_| "Не удалось открыть скачанный файл.")?;
    if !verified(&staged.0,release) { return Err("Файл обновления изменился. Установка отменена."); }
    let old_hash = File::open(exe).and_then(|mut f|file_hash(&mut f))
        .map_err(|_| "Не удалось прочитать текущую версию.")?;

    // Windows allows a running image to be renamed within its directory. Keep
    // this instance alive until the verified replacement actually starts.
    move_file(exe,&backup).map_err(|_| "Не удалось заменить файл GlassDesk. Проверь доступ к папке.")?;
    let restore = || move_file(&backup,exe)
        .map_err(|_| "Не получилось вернуть прежнее имя файла. В папке GlassDesk осталась копия .previous.");
    if move_file(&staged.0,exe).is_err() {
        restore()?;
        return Err("Установка не удалась. Прежняя версия сохранена.");
    }
    if start(exe,pid,&old_hash).is_err() {
        move_file(exe,&staged.0).map_err(|_| "Не удалось запустить обновление. Прежний файл сохранён рядом с GlassDesk.")?;
        restore()?;
        return Err("Новая версия не запустилась. Прежняя версия восстановлена.");
    }
    Ok(())
}

pub fn install(release: &Release, before_swap: impl FnOnce() -> bool) -> Result<(), &'static str> {
    if !build().is_some_and(|n| release.number > n) { return Err("Проверь обновления ещё раз."); }
    let exe = std::env::current_exe().map_err(|_| "Не удалось найти файл GlassDesk.")?;
    let staged = download(&exe,release)?;
    if !before_swap() { return Err("Установка отменена."); }
    swap_and_start(&exe,&staged,release,|file,pid,hash| {
        Command::new(file).arg(RESTART).arg(pid.to_string()).arg(hash).spawn().map(|_| ())
    })
}

fn wait_for_previous(pid: u32, hash: &str) -> bool {
    let Ok(exe) = std::env::current_exe() else { return false };
    let backup = sibling(&exe,pid,"previous");
    if pid == 0 || pid == std::process::id() || hash.len() != 64 || !backup.is_file() { return false; }
    unsafe {
        if let Ok(h) = OpenProcess(PROCESS_SYNCHRONIZE,false,pid) {
            let done = WaitForSingleObject(h,30_000) == WAIT_OBJECT_0;
            let _ = CloseHandle(h);
            if !done { return false; }
        }
    }
    // A restart never accepts a deletion path from the command line.
    if File::open(&backup).and_then(|mut f|file_hash(&mut f)).ok().as_deref() == Some(hash) {
        let _ = fs::remove_file(backup);
    }
    true
}

pub fn finish_restart() -> bool {
    let mut args = std::env::args().skip(1);
    if args.next().as_deref() != Some(RESTART) || !cfg!(debug_assertions) { return false; }
    let Some(pid) = args.next().and_then(|s|s.parse().ok()) else { return false };
    let Some(hash) = args.next() else { return false };
    wait_for_previous(pid,&hash)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn item(n: u64) -> Value {
        json!({"tag_name":format!("desktop-preview-{n}"),"prerelease":true,"draft":false,
          "published_at":"2027-01-01T14:44:55Z",
          "assets":[{"name":ASSET,"browser_download_url":Release::url(n),"size":42_227_200,
              "state":"uploaded","digest":format!("sha256:{}","ba".repeat(32))}]})
    }

    #[test]
    fn filter_release_feed() {
        let mut stable = item(35);
        stable["prerelease"] = json!(false);
        let mut draft = item(36);
        draft["draft"] = json!(true);
        let mut other = item(37);
        other["tag_name"] = json!("v3.0.0");
        let mut missing = item(38);
        missing["assets"][0]["digest"] = Value::Null;
        let mut foreign = item(39);
        foreign["assets"][0]["browser_download_url"] = json!("https://example.org/not-glassdesk");
        let mut partial = item(40);
        partial["assets"][0]["state"] = json!("starter");
        let mut huge = item(41);
        huge["assets"][0]["size"] = json!(LIMIT + 1);
        let invalid = vec![stable,draft,other,missing,foreign,partial,huge];
        for v in invalid { assert!(from_release(&v).is_none()); }
        let bytes = serde_json::to_vec(&vec![item(9),item(100),item(23)]).unwrap();
        assert_eq!(latest(&bytes).unwrap().number,100);
        assert!(latest(b"[]").is_none());
        assert!(latest(b"no connection").is_none());
    }

    fn release_for(path: &Path) -> Release {
        Release { number:100, size:fs::metadata(path).unwrap().len(),
            digest:file_hash(&mut File::open(path).unwrap()).unwrap() }
    }

    #[test]
    fn corruption_and_failed_launch_keep_the_previous_file() {
        let dir = std::env::temp_dir().join(format!("gd-rollback-{}",std::process::id()));
        fs::create_dir(&dir).unwrap();
        let exe = dir.join("GlassDesk Preview.exe");
        let staged = Download(dir.join("update.part"));
        fs::write(&exe,b"MZold").unwrap();
        fs::write(&staged.0,b"MZnew").unwrap();
        let release = release_for(&staged.0);
        fs::write(&staged.0,b"MZbad").unwrap();
        assert!(swap_and_start(&exe,&staged,&release,|_,_,_|panic!("corrupt file started")).is_err());
        assert_eq!(fs::read(&exe).unwrap(),b"MZold");
        fs::write(&staged.0,b"MZnew").unwrap();
        assert!(swap_and_start(&exe,&staged,&release,|path,_,_|{
            assert_eq!(fs::read(path)?,b"MZnew");
            Err(io::Error::other("simulated launch failure"))
        }).is_err());
        assert_eq!(fs::read(&exe).unwrap(),b"MZold");
        drop(staged);
        fs::remove_dir_all(dir).unwrap();
    }

    // Exercise the real Windows image lock, process hand-off and cleanup with
    // isolated copies of this test binary. Never open the user's desktop.
    #[test]
    fn running_image_handoff() {
        const NAME: &str = "preview_update::tests::running_image_handoff";
        let exe = std::env::current_exe().unwrap();
        let role = std::env::var("GD_TEST_ROLE").unwrap_or_default();
        if role == "previous" {
            let staged = Download(sibling(&exe,std::process::id(),"part"));
            fs::copy(&exe,&staged.0).unwrap();
            let release = release_for(&staged.0);
            swap_and_start(&exe,&staged,&release,|file,pid,hash| {
                Command::new(file).args(["--exact",NAME,"--nocapture"])
                    .env("GD_TEST_ROLE","next").env("GD_TEST_PID",pid.to_string())
                    .env("GD_TEST_HASH",hash).spawn().map(|_|())
            }).unwrap();
            return;
        }
        if role == "next" {
            let pid = std::env::var("GD_TEST_PID").unwrap().parse().unwrap();
            let hash = std::env::var("GD_TEST_HASH").unwrap();
            assert!(wait_for_previous(pid,&hash));
            assert!(!sibling(&exe,pid,"previous").exists());
            fs::write(exe.with_extension("ok"),b"restarted").unwrap();
            return;
        }
        let dir = std::env::temp_dir().join(format!("GlassDesk обновление (1) {}",std::process::id()));
        fs::create_dir(&dir).unwrap();
        let copy = dir.join("GlassDesk-Preview (2).exe");
        fs::copy(&exe,&copy).unwrap();
        let status = Command::new(&copy).args(["--exact",NAME,"--nocapture"])
            .env("GD_TEST_ROLE","previous").status().unwrap();
        assert!(status.success());
        for _ in 0..200 {
            if fs::read(copy.with_extension("ok")).unwrap_or_default() == b"restarted" { break; }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        assert!(copy.is_file() && copy.with_extension("ok").exists());
        for _ in 0..40 {
            if fs::remove_dir_all(&dir).is_ok() { return; }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        panic!("test copy still running");
    }

    #[test]
    #[ignore = "optional check against the public GitHub release feed"]
    fn public_preview_download() {
        let current = check().expect("public prerelease with a GitHub digest");
        let dummy = std::env::temp_dir().join("GlassDesk-release-check.exe");
        let _verified_download = download(&dummy,&current).unwrap();
        println!("Downloaded and verified {} ({} bytes)",current.version(),current.size);
    }
}

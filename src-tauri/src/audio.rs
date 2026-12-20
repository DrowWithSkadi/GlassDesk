// Уровни звука для «пляшущих» полосок: слушаем то, что играет в колонках/наушниках (WASAPI loopback),
// раскладываем на 5 полос частот и отдаём числа 0..1 примерно 30 раз в секунду.
// Ничего не записывается и никуда не отправляется — только громкость полос.
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::sync::Arc;
use std::time::{Duration, Instant};
use windows::Win32::Media::Audio::{
    eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator, MMDeviceEnumerator, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, WAVEFORMATEX,
};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED};

const N: usize = 1024;
pub const BANDS: usize = 5;
// границы полос, Гц: бас, низ-середина, середина, верх-середина, верх
const EDGES: [f32; BANDS + 1] = [40.0, 150.0, 500.0, 1600.0, 5000.0, 14000.0];

struct Fmt { rate: f32, ch: usize, bits: u16, float: bool }

fn fft(re: &mut [f32], im: &mut [f32]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 { j ^= bit; bit >>= 1; }
        j |= bit;
        if i < j { re.swap(i, j); im.swap(i, j); }
    }
    let mut len = 2;
    while len <= n {
        let ang = -2.0 * std::f32::consts::PI / len as f32;
        let (wr, wi) = (ang.cos(), ang.sin());
        let mut i = 0;
        while i < n {
            let (mut cr, mut ci) = (1.0f32, 0.0f32);
            for k in 0..len / 2 {
                let (a, b) = (i + k, i + k + len / 2);
                let tr = re[b] * cr - im[b] * ci;
                let ti = re[b] * ci + im[b] * cr;
                re[b] = re[a] - tr; im[b] = im[a] - ti;
                re[a] += tr; im[a] += ti;
                let nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
            }
            i += len;
        }
        len <<= 1;
    }
}

/// Работает, пока on == true; emit получает 5 чисел. Сам переподключается при смене устройства.
pub fn run(on: Arc<AtomicBool>, quit: Arc<AtomicBool>, emit: impl Fn([f32; BANDS])) {
    unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); }
    let win: Vec<f32> = (0..N).map(|i| 0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / (N as f32 - 1.0)).cos()).collect();
    let mut peak = [0.02f32; BANDS];
    while !quit.load(SeqCst) {
        if !on.load(SeqCst) { std::thread::sleep(Duration::from_millis(400)); continue; }
        let _ = capture(&on, &quit, &win, &mut peak, &emit);
        // ошибка (сменили наушники и т.п.) — пауза и заново
        emit([0.0; BANDS]);
        std::thread::sleep(Duration::from_millis(1500));
    }
}

fn capture(on: &AtomicBool, quit: &AtomicBool, win: &[f32], peak: &mut [f32; BANDS], emit: &impl Fn([f32; BANDS])) -> windows::core::Result<()> {
    unsafe {
        let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let dev = en.GetDefaultAudioEndpoint(eRender, eConsole)?;
        let client: IAudioClient = dev.Activate(CLSCTX_ALL, None)?;
        let pf: *mut WAVEFORMATEX = client.GetMixFormat()?;
        let f = &*pf;
        let tag = f.wFormatTag;
        let fmt = Fmt { rate: f.nSamplesPerSec as f32, ch: f.nChannels.max(1) as usize, bits: f.wBitsPerSample, float: tag == 3 || (tag == 0xFFFE && f.wBitsPerSample == 32) };
        let r = client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 2_000_000, 0, pf, None);
        CoTaskMemFree(Some(pf as *const _));
        r?;
        let cap: IAudioCaptureClient = client.GetService()?;
        client.Start()?;
        let mut ring = vec![0f32; N];
        let mut wpos = 0usize;
        let mut last_data = Instant::now();
        let mut last_emit = Instant::now();
        let mut re = vec![0f32; N];
        let mut im = vec![0f32; N];
        let res = (|| -> windows::core::Result<()> {
            loop {
                if quit.load(SeqCst) || !on.load(SeqCst) { return Ok(()); }
                std::thread::sleep(Duration::from_millis(12));
                loop {
                    let n = cap.GetNextPacketSize()?;
                    if n == 0 { break; }
                    let mut data: *mut u8 = std::ptr::null_mut();
                    let mut frames = 0u32;
                    let mut flags = 0u32;
                    cap.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
                    let silent = flags & 2 != 0;
                    for i in 0..frames as usize {
                        let mut s = 0f32;
                        if !silent && !data.is_null() {
                            for c in 0..fmt.ch {
                                let k = i * fmt.ch + c;
                                s += if fmt.float { *(data as *const f32).add(k) }
                                     else if fmt.bits == 16 { *(data as *const i16).add(k) as f32 / 32768.0 }
                                     else if fmt.bits == 32 { *(data as *const i32).add(k) as f32 / 2147483648.0 }
                                     else { 0.0 };
                            }
                            s /= fmt.ch as f32;
                        }
                        ring[wpos] = s;
                        wpos = (wpos + 1) % N;
                    }
                    cap.ReleaseBuffer(frames)?;
                    if frames > 0 { last_data = Instant::now(); }
                }
                if last_emit.elapsed() < Duration::from_millis(33) { continue; }
                last_emit = Instant::now();
                if last_data.elapsed() > Duration::from_millis(250) { emit([0.0; BANDS]); continue; }
                for i in 0..N { re[i] = ring[(wpos + i) % N] * win[i]; im[i] = 0.0; }
                fft(&mut re, &mut im);
                let hz = fmt.rate / N as f32;
                let mut out = [0f32; BANDS];
                for b in 0..BANDS {
                    let (lo, hi) = (((EDGES[b] / hz) as usize).max(1), ((EDGES[b + 1] / hz) as usize).min(N / 2 - 1));
                    let mut e = 0f32;
                    for k in lo..=hi.max(lo) { e += (re[k] * re[k] + im[k] * im[k]).sqrt(); }
                    e /= (hi.max(lo) - lo + 1) as f32;
                    // автоусиление: у каждой полосы свой «потолок», который медленно опускается
                    peak[b] = (peak[b] * 0.996).max(e).max(0.004);
                    out[b] = (e / peak[b]).clamp(0.0, 1.0).powf(0.8);
                }
                emit(out);
            }
        })();
        let _ = client.Stop();
        res
    }
}

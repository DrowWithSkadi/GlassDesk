// «Сейчас играет»: то, что Windows показывает в своём медиа-окошке (Spotify, браузер, Яндекс Музыка...)
use serde_json::{json, Value};
use std::path::Path;
use windows::core::Interface;
use windows::Media::Control::{GlobalSystemMediaTransportControlsSessionManager as Mgr, GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status};
use windows::Storage::Streams::{DataReader, IInputStream};

pub struct Media { mgr: Option<Mgr>, last_key: String, art_ver: u64 }

impl Media {
    pub fn new() -> Self { Media { mgr: None, last_key: String::new(), art_ver: 0 } }

    fn mgr(&mut self) -> Option<Mgr> {
        if self.mgr.is_none() { self.mgr = Mgr::RequestAsync().ok().and_then(|op| op.get().ok()); }
        self.mgr.clone()
    }

    /// Возвращает JSON для виджета; обложку сохраняет в dir/art-N.img
    pub fn poll(&mut self, dir: &Path) -> Value {
        let Some(mgr) = self.mgr() else { return json!({}) };
        let Ok(s) = mgr.GetCurrentSession() else { return json!({}) };
        let Ok(p) = s.TryGetMediaPropertiesAsync().and_then(|op| op.get()) else { return json!({}) };
        let title = p.Title().map(|h| h.to_string()).unwrap_or_default();
        let artist = p.Artist().map(|h| h.to_string()).unwrap_or_default();
        let key = format!("{title}|{artist}");
        if key != self.last_key {
            self.last_key = key;
            self.art_ver += 1;
            let _ = std::fs::create_dir_all(dir);
            if let Ok(entries) = std::fs::read_dir(dir) { for e in entries.flatten() { let _ = std::fs::remove_file(e.path()); } }
            if let Ok(thumb) = p.Thumbnail() {
                let r: windows::core::Result<Vec<u8>> = (|| {
                    let st = thumb.OpenReadAsync()?.get()?;
                    let size = st.Size()? as u32;
                    let input: IInputStream = st.cast()?;
                    let rd = DataReader::CreateDataReader(&input)?;
                    rd.LoadAsync(size)?.get()?;
                    let mut buf = vec![0u8; size as usize];
                    rd.ReadBytes(&mut buf)?;
                    Ok(buf)
                })();
                if let Ok(buf) = r { let _ = std::fs::write(dir.join(format!("art-{}.img", self.art_ver)), buf); }
            }
        }
        let status = match s.GetPlaybackInfo().and_then(|i| i.PlaybackStatus()) {
            Ok(Status::Playing) => "Playing",
            Ok(Status::Paused) => "Paused",
            Ok(Status::Stopped) => "Stopped",
            _ => "Unknown",
        };
        let (pos, dur) = match s.GetTimelineProperties() {
            Ok(t) => (t.Position().map(|v| v.Duration as f64 / 1e7).unwrap_or(0.0), t.EndTime().map(|v| v.Duration as f64 / 1e7).unwrap_or(0.0)),
            Err(_) => (0.0, 0.0),
        };
        let app = s.SourceAppUserModelId().map(|h| h.to_string()).unwrap_or_default();
        let can_seek = s.GetPlaybackInfo().and_then(|i| i.Controls()).and_then(|c| c.IsPlaybackPositionEnabled()).unwrap_or(false);
        let art = dir.join(format!("art-{}.img", self.art_ver));
        json!({ "title": title, "artist": artist, "status": status, "pos": pos, "dur": dur, "app": app, "art": self.art_ver, "canSeek": can_seek,
                "artPath": if art.exists() { Some(art.to_string_lossy().to_string()) } else { None } })
    }

    pub fn control(&mut self, action: &str) {
        let Some(mgr) = self.mgr() else { return };
        let Ok(s) = mgr.GetCurrentSession() else { return };
        if let Some(sec) = action.strip_prefix("seek:").and_then(|v| v.parse::<f64>().ok()) {
            let _ = s.TryChangePlaybackPositionAsync((sec.max(0.0) * 1e7) as i64).and_then(|op| op.get());
            return;
        }
        let _ = match action {
            "play" => s.TryTogglePlayPauseAsync().map(|_| ()),
            "next" => s.TrySkipNextAsync().map(|_| ()),
            "prev" => s.TrySkipPreviousAsync().map(|_| ()),
            _ => Ok(()),
        };
    }
}

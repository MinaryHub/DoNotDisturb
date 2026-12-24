//! 저장 파일 하나(save.json)와 바로 전 것(save.json.bak).
//! 쓰는 도중 꺼져도 둘 중 하나는 온전하게 남는다: 임시 파일에 다 쓴 다음에 이름을 바꾼다.

use std::fs::{self, File};
use std::io::{self, Write};
use std::path::Path;

const NAME: &str = "save.json";
const BACKUP: &str = "save.json.bak";
const TEMP: &str = "save.json.tmp";

/// 읽을 수 있는 가장 새 저장. 깨졌으면 바로 전 것, 둘 다 없으면 None (처음 켠 것)
pub fn read(dir: &Path) -> Option<String> {
    [NAME, BACKUP].iter().find_map(|name| {
        let text = fs::read_to_string(dir.join(name)).ok()?;
        serde_json::from_str::<serde_json::Value>(&text).ok()?;
        Some(text)
    })
}

pub fn write(dir: &Path, text: &str) -> io::Result<()> {
    // 깨진 내용으로 온전한 저장을 덮지 않는다
    serde_json::from_str::<serde_json::Value>(text)?;
    fs::create_dir_all(dir)?;
    let temp = dir.join(TEMP);
    let mut file = File::create(&temp)?;
    file.write_all(text.as_bytes())?;
    file.sync_all()?;
    drop(file);
    let main = dir.join(NAME);
    if main.exists() {
        fs::rename(&main, dir.join(BACKUP))?;
    }
    fs::rename(&temp, &main)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("dnd-save-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn 처음에는_저장이_없다() {
        assert_eq!(read(&folder("first")), None);
    }

    #[test]
    fn 쓴_것을_다시_읽는다() {
        let dir = folder("round");
        write(&dir, r#"{"day":1}"#).unwrap();
        write(&dir, r#"{"day":2}"#).unwrap();
        assert_eq!(read(&dir).as_deref(), Some(r#"{"day":2}"#));
        assert!(!dir.join(TEMP).exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn 깨진_저장이면_바로_전_것을_쓴다() {
        let dir = folder("broken");
        write(&dir, r#"{"day":1}"#).unwrap();
        write(&dir, r#"{"day":2}"#).unwrap();
        fs::write(dir.join(NAME), r#"{"day":"#).unwrap();
        assert_eq!(read(&dir).as_deref(), Some(r#"{"day":1}"#));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn 깨진_내용은_쓰지_않는다() {
        let dir = folder("refuse");
        write(&dir, r#"{"day":1}"#).unwrap();
        assert!(write(&dir, "{").is_err());
        assert_eq!(read(&dir).as_deref(), Some(r#"{"day":1}"#));
        fs::remove_dir_all(dir).unwrap();
    }
}

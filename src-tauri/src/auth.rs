//! Het token van je account (vanaf 0.32.0). Het scherm zit nu in de app
//! (tauri://localhost) en heeft dus geen cookie op ohmydaw.com; in plaats
//! daarvan bewaart de app hier het token dat de server bij het inloggen gaf, en
//! stuurt het scherm het als `Authorization: Bearer` mee (src/lib/api.ts).
//!
//! Een bestand in de map van de app, alleen leesbaar voor jou (0600), en niet de
//! sleutelhanger van het systeem: de Mac-build is nog niet ondertekend, dus elke
//! update is voor de sleutelhanger een ander programma en dan vraagt macOS bij
//! elke start om toestemming. Met een Developer ID kan het naar de sleutelhanger.

use std::fs;
use std::path::PathBuf;

use tauri::{AppHandle, Manager};

fn token_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("account-token"))
}

/// Het bewaarde token, of niets (niet ingelogd).
#[tauri::command(async)]
pub fn auth_token_get(app: AppHandle) -> Result<Option<String>, String> {
    match fs::read_to_string(token_file(&app)?) {
        Ok(t) if !t.trim().is_empty() => Ok(Some(t.trim().to_string())),
        _ => Ok(None),
    }
}

/// Bewaren na inloggen, weggooien (`None`) na uitloggen.
#[tauri::command(async)]
pub fn auth_token_set(app: AppHandle, token: Option<String>) -> Result<(), String> {
    let path = token_file(&app)?;
    let Some(token) = token.filter(|t| !t.trim().is_empty()) else {
        let _ = fs::remove_file(&path);
        return Ok(());
    };
    // Een token is base64url; alles anders weigeren we, dan kan er niets vreemds in het bestand.
    if token.len() > 200 || !token.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
        return Err("not a valid token".into());
    }
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, token.as_bytes()).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600)).map_err(|e| e.to_string())?;
    }
    fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

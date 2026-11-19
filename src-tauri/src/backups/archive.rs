//! ORGANISATIONBK1 container format and bounded byte-level validation.
//! No catalogue is opened or initialized by this module.
use super::io_error;
use crate::repository::DbResult;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs::{self, File},
    io::{Read, Seek, SeekFrom},
    path::Path,
};

pub(super) const MAGIC: &[u8] = b"ORGANISATIONBK1";
pub(super) const FORMAT_VERSION: u32 = 1;
pub(super) const MAX_ENTRIES: usize = 50_000;
pub(super) const MAX_MANIFEST: u64 = 10 * 1024 * 1024;
pub(super) const MAX_ARCHIVE_BYTES: u64 = 20 * 1024 * 1024 * 1024;
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ArchiveEntry {
    pub(super) name: String,
    pub(super) offset: u64,
    pub(super) size: u64,
    pub(super) sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct BackupManifest {
    pub(super) format_version: u32,
    pub(super) created_at: u64,
    pub(super) app_version: String,
    pub(super) schema_version: i64,
    pub(super) kind: String,
    pub(super) portrait_count: i64,
    pub(super) board_count: i64,
    pub(super) tag_count: i64,
    #[serde(default)]
    pub(super) feedback_count: i64, // Archived metadata for compatibility with older backups.
    pub(super) linked_folder_count: i64,
    pub(super) image_count: usize,
    pub(super) missing_managed_files: usize,
    pub(super) entries: Vec<ArchiveEntry>,
}

pub(super) fn sha256_reader(file: &mut File, offset: u64, size: u64) -> DbResult<String> {
    file.seek(SeekFrom::Start(offset))
        .map_err(|e| io_error("Unable to inspect the backup", e))?;
    let mut remaining = size;
    let mut hash = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    while remaining > 0 {
        let wanted = usize::try_from(remaining.min(buffer.len() as u64)).unwrap();
        let read = file
            .read(&mut buffer[..wanted])
            .map_err(|e| io_error("Unable to verify the backup", e))?;
        if read == 0 {
            return Err("The backup ended before all recorded data was found.".into());
        }
        hash.update(&buffer[..read]);
        remaining -= read as u64;
    }
    Ok(format!("{:x}", hash.finalize()))
}
fn read_manifest(path: &Path) -> DbResult<(BackupManifest, u64, u64)> {
    crate::restore_recovery::kind(path, false)?.ok_or("The selected backup is missing.")?;
    let size = fs::metadata(path)
        .map_err(|e| io_error("Unable to read the selected backup", e))?
        .len();
    if size > MAX_ARCHIVE_BYTES {
        return Err("This backup is larger than the supported 20 GB limit.".into());
    }
    let mut file =
        File::open(path).map_err(|e| io_error("Unable to open the selected backup", e))?;
    let mut magic = vec![0u8; MAGIC.len()];
    file.read_exact(&mut magic)
        .map_err(|_| "This is not an ORGANISATION backup.".to_string())?;
    if magic != MAGIC {
        return Err("This is not an ORGANISATION backup.".into());
    }
    let mut length = [0u8; 8];
    file.read_exact(&mut length)
        .map_err(|_| "The backup manifest is incomplete.".to_string())?;
    let length = u64::from_le_bytes(length);
    if length == 0 || length > MAX_MANIFEST {
        return Err("The backup manifest size is invalid.".into());
    }
    let mut json =
        vec![0u8; usize::try_from(length).map_err(|_| "The backup manifest is too large.")?];
    file.read_exact(&mut json)
        .map_err(|_| "The backup manifest is incomplete.".to_string())?;
    let manifest: BackupManifest =
        serde_json::from_slice(&json).map_err(|_| "The backup manifest is invalid.".to_string())?;
    Ok((manifest, (MAGIC.len() + 8) as u64 + length, size))
}
pub(super) fn valid_entry(name: &str) -> bool {
    name == "catalogue.sqlite3"
        || name.strip_prefix("media/").is_some_and(|v| {
            // Extracted entries must be ordinary leaf files, including on Windows.
            let stem = v
                .split('.')
                .next()
                .unwrap_or("")
                .trim_end()
                .to_ascii_uppercase();
            !v.is_empty()
                && !v.ends_with(['.', ' '])
                && !v
                    .chars()
                    .any(|c| c.is_control() || "<>:\"/\\\\|?*".contains(c))
                && !matches!(
                    stem.as_str(),
                    "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
                )
                && !["COM", "LPT"].iter().any(|prefix| {
                    stem.strip_prefix(prefix)
                        .is_some_and(|n| n.chars().count() == 1 && "0123456789¹²³".contains(n))
                })
        })
}
pub(super) fn validate(path: &Path, full: bool) -> DbResult<(BackupManifest, u64, u64)> {
    let (manifest, payload, size) = read_manifest(path)?;
    if manifest.format_version != FORMAT_VERSION {
        return Err("This backup format is not supported by this version of ORGANISATION.".into());
    }
    if manifest.entries.is_empty() || manifest.entries.len() > MAX_ENTRIES {
        return Err("The backup contains an invalid number of files.".into());
    }
    if manifest.portrait_count < 0
        || manifest.board_count < 0
        || manifest.tag_count < 0
        || manifest.linked_folder_count < 0
        || manifest.image_count != manifest.entries.len().saturating_sub(1)
    {
        return Err("The backup manifest contains invalid record counts.".into());
    }
    let mut names: HashSet<String> = HashSet::new();
    let mut file = File::open(path).map_err(|e| io_error("Unable to open the backup", e))?;
    let mut end = 0u64;
    for entry in &manifest.entries {
        if !valid_entry(&entry.name) || !names.insert(entry.name.clone()) {
            return Err("The backup contains an unsafe or duplicate file name.".into());
        }
        if entry.offset != end {
            return Err("The backup contains an invalid file layout.".into());
        }
        end = entry
            .offset
            .checked_add(entry.size)
            .ok_or("A backup entry size is invalid.")?;
        if full && sha256_reader(&mut file, payload + entry.offset, entry.size)? != entry.sha256 {
            return Err(format!(
                "The backup failed its integrity check at {}.",
                entry.name
            ));
        }
    }
    if !names.contains("catalogue.sqlite3") || payload.checked_add(end) != Some(size) {
        return Err("The backup contents are incomplete.".into());
    }
    Ok((manifest, payload, size))
}

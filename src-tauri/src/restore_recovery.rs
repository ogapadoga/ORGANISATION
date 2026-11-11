//! Filesystem restore transaction, replayed before SQLite can initialize a library.
use crate::repository::DbResult;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};

pub(crate) const JOURNAL: &str = "restore-transaction.json";
const DB: &str = "catalogue.sqlite3";
const PARTS: [&str; 4] = [
    DB,
    "catalogue.sqlite3-wal",
    "catalogue.sqlite3-shm",
    "thumbnails",
];
fn error(message: impl std::fmt::Display) -> String {
    format!("Recovery required: {message}. Saved files were retained. Close ORGANISATION and preserve this library folder before restoring a verified backup or requesting recovery help.")
}
#[cfg(windows)]
fn reparse(meta: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    meta.file_attributes() & 0x400 != 0
}
#[cfg(not(windows))]
fn reparse(_: &fs::Metadata) -> bool {
    false
}
fn metadata_result(value: std::io::Result<fs::Metadata>) -> DbResult<Option<fs::Metadata>> {
    match value {
        Ok(m) if m.file_type().is_symlink() || reparse(&m) => {
            Err(error("a path is a symbolic link or Windows reparse point"))
        }
        Ok(m) => Ok(Some(m)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(error(format!("a path cannot be inspected: {e}"))),
    }
}
pub(crate) fn metadata(path: &Path) -> DbResult<Option<fs::Metadata>> {
    if path
        .components()
        .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return Err(error("parent traversal is not a restore path"));
    }
    let mut leaf = None;
    for p in path.ancestors().filter(|p| !p.as_os_str().is_empty()) {
        let m = metadata_result(fs::symlink_metadata(p))?;
        if p != path && m.as_ref().is_some_and(|m| !m.is_dir()) {
            return Err(error("a path has a non-directory ancestor"));
        }
        if p == path {
            leaf = m;
        }
    }
    Ok(leaf)
}
pub(crate) fn kind(path: &Path, directory: bool) -> DbResult<Option<fs::Metadata>> {
    let m = metadata(path)?;
    if m.as_ref()
        .is_some_and(|m| if directory { !m.is_dir() } else { !m.is_file() })
    {
        return Err(error(format!(
            "{} has an invalid file type",
            path.display()
        )));
    }
    Ok(m)
}
pub(crate) fn validate_root(root: &Path) -> DbResult<()> {
    kind(root, true)?;
    for p in [
        DB,
        "catalogue.sqlite3-wal",
        "catalogue.sqlite3-shm",
        JOURNAL,
        "library.lock",
    ] {
        kind(&root.join(p), false)?;
    }
    for p in ["thumbnails", "backups"] {
        kind(&root.join(p), true)?;
    }
    Ok(())
}
/// Resolve the existing database's actual parent before locking/opening it. This
/// retains the packaged-launcher AppData resolution without accepting links.
pub(crate) fn resolve_root(root: &Path) -> DbResult<PathBuf> {
    validate_root(root)?;
    fs::create_dir_all(root).map_err(error)?;
    let resolved = if metadata(&root.join(DB))?.is_some() {
        fs::canonicalize(root.join(DB))
            .map_err(error)?
            .parent()
            .ok_or_else(|| error("catalogue has no parent"))?
            .to_path_buf()
    } else {
        fs::canonicalize(root).map_err(error)?
    };
    validate_root(&resolved)?;
    Ok(resolved)
}
fn retained_work(root: &Path) -> DbResult<()> {
    validate_root(root)?;
    if kind(&root.join(DB), false)?.is_some_and(|m| m.len() > 0) {
        return Ok(());
    }
    for p in ["thumbnails", "backups"] {
        let path = root.join(p);
        if metadata(&path)?.is_some()
            && fs::read_dir(path)
                .map_err(error)?
                .next()
                .transpose()
                .map_err(error)?
                .is_some()
        {
            return Err(error(
                "the catalogue is missing or empty but media or backups remain",
            ));
        }
    }
    for p in ["catalogue.sqlite3-wal", "catalogue.sqlite3-shm"] {
        if metadata(&root.join(p))?.is_some() {
            return Err(error(
                "the catalogue is missing or empty but SQLite sidecars remain",
            ));
        }
    }
    for entry in fs::read_dir(root).map_err(error)? {
        let name = entry
            .map_err(error)?
            .file_name()
            .to_string_lossy()
            .to_lowercase();
        if name.contains("restore-")
            || name.starts_with("recovery-")
            || name.starts_with("catalogue.pre-")
            || name.starts_with("catalogue.backup-")
            || name.ends_with(".organisation-backup")
        {
            return Err(error(
                "the catalogue is missing or empty but recovery evidence remains",
            ));
        }
    }
    Ok(())
}
fn hash(path: &Path) -> DbResult<String> {
    kind(path, false)?.ok_or_else(|| error("a saved file is missing"))?;
    let mut file = fs::File::open(path).map_err(error)?;
    let mut hash = Sha256::new();
    let mut buf = [0; 65536];
    loop {
        let n = file.read(&mut buf).map_err(error)?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
    }
    Ok(format!("{:x}", hash.finalize()))
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Identity {
    files: Vec<(String, String)>,
}
fn identity(path: &Path, directory: bool) -> DbResult<Option<Identity>> {
    if kind(path, directory)?.is_none() {
        return Ok(None);
    }
    let mut files = vec![];
    if directory {
        for item in fs::read_dir(path).map_err(error)? {
            let item = item.map_err(error)?;
            let name = item
                .file_name()
                .into_string()
                .map_err(|_| error("a photo filename is not valid Unicode"))?;
            files.push((name, hash(&item.path())?));
        }
        files.sort();
    } else {
        files.push((String::new(), hash(path)?));
    }
    Ok(Some(Identity { files }))
}
fn durable_new(path: &Path, bytes: &[u8]) -> DbResult<()> {
    kind(path, false)?;
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(error)?;
    file.write_all(bytes)
        .and_then(|_| file.sync_all())
        .map_err(error)
}
pub(crate) fn copy_sync(source: &Path, target: &Path) -> DbResult<()> {
    kind(source, false)?.ok_or_else(|| error("a restore source is missing"))?;
    let mut input = fs::File::open(source).map_err(error)?;
    let mut output = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(target)
        .map_err(error)?;
    std::io::copy(&mut input, &mut output)
        .and_then(|_| output.sync_all())
        .map_err(error)
}
fn move_new(from: &Path, to: &Path) -> DbResult<()> {
    metadata(from)?.ok_or_else(|| error("a required restore component is missing"))?;
    if metadata(to)?.is_some() {
        return Err(error("a restore destination already exists"));
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows::{
            core::PCWSTR,
            Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_WRITE_THROUGH},
        };
        let from: Vec<u16> = from.as_os_str().encode_wide().chain(Some(0)).collect();
        let to: Vec<u16> = to.as_os_str().encode_wide().chain(Some(0)).collect();
        unsafe {
            MoveFileExW(
                PCWSTR(from.as_ptr()),
                PCWSTR(to.as_ptr()),
                MOVEFILE_WRITE_THROUGH,
            )
        }
        .map_err(error)?;
    }
    #[cfg(not(windows))]
    {
        fs::rename(from, to).map_err(error)?;
        fs::File::open(
            to.parent()
                .ok_or_else(|| error("restore path has no parent"))?,
        )
        .and_then(|f| f.sync_all())
        .map_err(error)?;
    }
    Ok(())
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Transaction {
    version: u8,
    token: String,
    previous: Vec<Option<Identity>>,
    replacement: Vec<Option<Identity>>,
}
impl Transaction {
    pub(crate) fn new(root: &Path) -> DbResult<Self> {
        validate_root(root)?;
        if metadata(&root.join(JOURNAL))?.is_some() {
            return Err(error("an earlier restore needs startup recovery"));
        }
        Ok(Self {
            version: 1,
            token: uuid::Uuid::new_v4().simple().to_string(),
            previous: vec![],
            replacement: vec![],
        })
    }
    pub(crate) fn path(&self, root: &Path, part: usize, previous: bool) -> PathBuf {
        root.join(format!(
            "restore-{}-{}-{}",
            self.token,
            if previous { "previous" } else { "new" },
            PARTS[part]
        ))
    }
    fn marker(&self, root: &Path) -> PathBuf {
        root.join(format!("restore-committed-{}", self.token))
    }
    fn validate(&self, root: &Path) -> DbResult<()> {
        if self.version != 1
            || self.token.len() != 32
            || !self.token.bytes().all(|v| v.is_ascii_hexdigit())
        {
            return Err(error("the restore journal has an invalid version or token"));
        }
        // Journal identities are typed inventories, never arbitrary file paths.
        for pair in [&self.previous, &self.replacement] {
            if !pair.is_empty() && pair.len() != 4 {
                return Err(error("invalid restore component count"));
            }
            for (i, identity) in pair.iter().enumerate() {
                if let Some(identity) = identity {
                    if (i != 3 && (identity.files.len() != 1 || !identity.files[0].0.is_empty()))
                        || identity.files.iter().any(|(name, hash)| {
                            hash.len() != 64
                                || !hash.bytes().all(|b| b.is_ascii_hexdigit())
                                || (i == 3
                                    && (name.is_empty()
                                        || name.contains(['/', '\\', ':'])
                                        || name == "."
                                        || name == ".."))
                        })
                        || identity.files.windows(2).any(|v| v[0].0 >= v[1].0)
                    {
                        return Err(error("invalid restore component identity"));
                    }
                }
            }
        }
        validate_root(root)?;
        kind(&self.marker(root), false)?;
        for i in 0..PARTS.len() {
            for old in [false, true] {
                kind(&self.path(root, i, old), i == 3)?;
            }
        }
        Ok(())
    }
    pub(crate) fn prepare(&mut self, root: &Path) -> DbResult<()> {
        self.validate(root)?;
        for (i, part) in PARTS.iter().enumerate() {
            if metadata(&self.path(root, i, true))?.is_some() {
                return Err(error("a previous-restore destination is occupied"));
            }
            self.previous.push(identity(&root.join(part), i == 3)?);
            self.replacement
                .push(identity(&self.path(root, i, false), i == 3)?);
        }
        if self.previous[0].is_none()
            || kind(&root.join(DB), false)?.is_none_or(|m| m.len() == 0)
            || self.replacement[0].is_none()
            || self.replacement[3].is_none()
            || self.replacement[1].is_some()
            || self.replacement[2].is_some()
        {
            return Err(error("the previous or staged restore pair is incomplete"));
        }
        let bytes = serde_json::to_vec(self).map_err(error)?;
        if bytes.len() > 16 * 1024 * 1024 {
            return Err(error("the restore inventory exceeds 16 MB"));
        }
        durable_new(&root.join(JOURNAL), &bytes)
    }
    fn matches(&self, root: &Path, replacement: bool) -> DbResult<()> {
        let expected = if replacement {
            &self.replacement
        } else {
            &self.previous
        };
        for (i, expected) in expected.iter().enumerate() {
            if identity(&root.join(PARTS[i]), i == 3)? != *expected {
                return Err(error(
                    "the saved database/media pair does not match its restore record",
                ));
            }
        }
        Ok(())
    }
    pub(crate) fn swap(&self, root: &Path) -> DbResult<()> {
        self.validate(root)?;
        for (i, part) in PARTS.iter().enumerate() {
            if self.previous[i].is_some() {
                move_new(&root.join(part), &self.path(root, i, true))?;
            }
        }
        for i in [0, 3] {
            move_new(&self.path(root, i, false), &root.join(PARTS[i]))?;
        }
        self.matches(root, true)
    }
    pub(crate) fn commit(&self, root: &Path) -> DbResult<()> {
        self.matches(root, true)?;
        durable_new(&self.marker(root), b"committed\n")
    }
    fn finish(&self, root: &Path) -> DbResult<()> {
        // Remove intent first. A retained marker alone must never request rollback.
        fs::remove_file(root.join(JOURNAL)).map_err(error)?;
        Ok(()) // Previous/new pairs and the commit marker remain for manual recovery.
    }
    fn rollback(&self, root: &Path) -> DbResult<()> {
        self.validate(root)?;
        // Prove the ENTIRE previous pair exists before any mutation. Fingerprints
        // distinguish not-yet-moved / already-restored files during repeated replay.
        let mut sources = vec![];
        for (i, part) in PARTS.iter().enumerate() {
            let old = self.path(root, i, true);
            if self.previous[i].is_none() && metadata(&old)?.is_some() {
                return Err(error(
                    "an unexpected previous component contradicts the journal",
                ));
            }
            let live = root.join(part);
            let source = if metadata(&old)?.is_some() { old } else { live };
            if self.previous[i].is_some() && identity(&source, i == 3)? != self.previous[i] {
                return Err(error(
                    "the complete previous database/media pair cannot be established",
                ));
            }
            sources.push(source);
        }
        for (i, source) in sources.iter().enumerate() {
            let live = root.join(PARTS[i]);
            if self.previous[i].is_none() || *source != live {
                if metadata(&live)?.is_some() {
                    move_new(
                        &live,
                        &root.join(format!(
                            "restore-retained-{}-{}",
                            uuid::Uuid::new_v4(),
                            PARTS[i]
                        )),
                    )?;
                }
                if self.previous[i].is_some() {
                    move_new(source, &live)?;
                }
            }
        }
        self.matches(root, false)?;
        self.finish(root)
    }
}
pub(crate) fn recover(root: &Path) -> DbResult<()> {
    validate_root(root)?;
    let path = root.join(JOURNAL);
    let Some(meta) = kind(&path, false)? else {
        return retained_work(root);
    };
    if meta.len() > 16 * 1024 * 1024 {
        return Err(error("the restore journal exceeds its supported size"));
    }
    let tx: Transaction = serde_json::from_slice(&fs::read(path).map_err(error)?)
        .map_err(|_| error("the restore journal is malformed or unreadable"))?;
    tx.validate(root)?;
    if tx.previous.len() != 4
        || tx.replacement.len() != 4
        || tx.previous[0].is_none()
        || tx.replacement[0].is_none()
        || tx.replacement[3].is_none()
        || tx.replacement[1].is_some()
        || tx.replacement[2].is_some()
    {
        return Err(error(
            "the restore journal has an incomplete pair description",
        ));
    }
    // No paths come from journal content: only validated token + fixed local names.
    match kind(&tx.marker(root), false)? {
        None => tx.rollback(root)?,
        Some(m) => {
            if m.len() != 10 || fs::read(tx.marker(root)).map_err(error)? != b"committed\n" {
                return Err(error(
                    "the restore commit marker is malformed or unreadable",
                ));
            }
            tx.matches(root, true)?;
            // A prior marker write may have completed but its flush failed.
            // Establish durability again before removing the rollback intent.
            fs::OpenOptions::new()
                .write(true)
                .open(tx.marker(root))
                .and_then(|file| file.sync_all())
                .map_err(error)?;
            tx.finish(root)?;
        }
    }
    retained_work(root)
}
/// Shared startup boundary; callers must own LibraryLock before entering.
pub(crate) fn startup(
    root: &Path,
    owner: &crate::library_lock::LibraryLock,
) -> DbResult<crate::repository::Repository> {
    owner.require(root)?;
    recover(root)?;
    crate::repository::Repository::open(&root.join(DB))
}
#[cfg(test)]
#[path = "restore_recovery_tests.rs"]
mod tests;

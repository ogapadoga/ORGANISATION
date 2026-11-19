//! A lifetime OS lock for each resolved data root, plus an in-process file barrier.
use crate::{
    repository::DbResult,
    restore_recovery::{kind, validate_root},
};
use std::{
    fs::{File, OpenOptions},
    path::{Path, PathBuf},
    sync::{RwLock, RwLockReadGuard, RwLockWriteGuard},
};
static FILE_OPERATIONS: RwLock<()> = RwLock::new(());
pub(crate) fn operation() -> DbResult<RwLockReadGuard<'static, ()>> {
    FILE_OPERATIONS
        .read()
        .map_err(|_| "Native file operations need an application restart.".into())
}
pub(crate) fn exclusive() -> DbResult<RwLockWriteGuard<'static, ()>> {
    FILE_OPERATIONS
        .write()
        .map_err(|_| "Native file operations need an application restart.".into())
}
#[cfg(test)]
#[test]
fn file_operations_are_excluded_while_restore_owns_the_writer() {
    let writer = exclusive().unwrap();
    assert!(matches!(
        FILE_OPERATIONS.try_read(),
        Err(std::sync::TryLockError::WouldBlock)
    ));
    drop(writer);
    drop(operation().unwrap());
}

pub(crate) struct LibraryLock {
    _file: File,
    root: PathBuf,
}
impl LibraryLock {
    pub(crate) fn acquire(root: &Path) -> DbResult<Self> {
        validate_root(root)?;
        let path = root.join("library.lock");
        kind(&path, false)?;
        let file = OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(path)
            .map_err(|e| format!("Cannot lock the library: {e}"))?;
        file.try_lock().map_err(|e|format!("This library is already open or cannot be exclusively locked. Close its other ORGANISATION window and retry: {e}"))?;
        Ok(Self {
            _file: file,
            root: std::fs::canonicalize(root).map_err(|e| e.to_string())?,
        })
    }
    pub(crate) fn require(&self, root: &Path) -> DbResult<()> {
        validate_root(root)?;
        if std::fs::canonicalize(root).map_err(|e| e.to_string())? != self.root {
            return Err("The library lock belongs to a different data root.".into());
        }
        Ok(())
    }
}

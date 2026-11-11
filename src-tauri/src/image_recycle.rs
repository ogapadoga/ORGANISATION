//! Recycle exactly one selected image. No permanent-delete fallback or shell command.
use crate::repository::DbResult;
use std::path::Path;
use windows::{
    core::PCWSTR,
    Win32::{
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
            COINIT_APARTMENTTHREADED,
        },
        UI::Shell::{
            FileOperation, IFileOperation, IShellItem, SHCreateItemFromParsingName,
            FOFX_ADDUNDORECORD, FOFX_EARLYFAILURE, FOFX_RECYCLEONDELETE, FOF_NOERRORUI,
            FOF_NO_CONNECTED_ELEMENTS, FOF_SILENT,
        },
    },
};

pub fn recycle(path: &Path) -> DbResult<()> {
    // A dedicated STA avoids inheriting a Tokio worker's COM apartment.
    let path = path.to_owned();
    std::thread::spawn(move || recycle_sta(&path))
        .join()
        .map_err(|_| "Recycle Bin operation was interrupted.".to_string())?
}
fn recycle_sta(path: &Path) -> DbResult<()> {
    use std::os::windows::ffi::OsStrExt;
    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() }
        }
    }
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED)
            .ok()
            .map_err(|e| format!("Cannot prepare Windows Recycle Bin: {e}"))?;
        let _apartment = Apartment;
        let result = (|| -> windows::core::Result<bool> {
            let operation: IFileOperation =
                CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)?;
            operation.SetOperationFlags(
                FOFX_RECYCLEONDELETE
                    | FOFX_ADDUNDORECORD
                    | FOFX_EARLYFAILURE
                    | FOF_NOERRORUI
                    | FOF_SILENT
                    | FOF_NO_CONNECTED_ELEMENTS,
            )?;
            let wide: Vec<u16> = dunce::simplified(path)
                .as_os_str()
                .encode_wide()
                .chain(Some(0))
                .collect();
            let item: IShellItem = SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None)?;
            operation.DeleteItem(&item, None)?;
            operation.PerformOperations()?;
            Ok(!operation.GetAnyOperationsAborted()?.as_bool())
        })();
        match result {
            Ok(true) if !path.try_exists().map_err(|e|e.to_string())?=>Ok(()),
            Ok(_)=>Err("The picture was not moved to the Recycle Bin. It may be in use, unavailable or the operation was cancelled.".into()),
            Err(error)=>Err(format!("Could not move this picture to the Recycle Bin: {error}. Refresh the folder and try again.")),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Stamp {
    pub bytes: u64,
    pub modified: u64,
    pub created: u64,
    volume: u32,
    index: u64,
}
pub fn stamp(path: &Path) -> DbResult<Stamp> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::{
        Foundation::HANDLE,
        Storage::FileSystem::{GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION},
    };
    let file = std::fs::File::open(path)
        .map_err(|_| "This picture is unavailable or in use. Refresh the folder.")?;
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info) }
        .map_err(|e| e.to_string())?;
    if info.dwFileAttributes & (0x10 | 0x400) != 0 {
        return Err(
            "Only regular image files can be recycled. Folders and links are protected.".into(),
        );
    }
    let ticks = |time: windows::Win32::Foundation::FILETIME| {
        ((time.dwHighDateTime as u64) << 32) | time.dwLowDateTime as u64
    };
    Ok(Stamp {
        bytes: ((info.nFileSizeHigh as u64) << 32) | info.nFileSizeLow as u64,
        modified: ticks(info.ftLastWriteTime),
        created: ticks(info.ftCreationTime),
        volume: info.dwVolumeSerialNumber,
        index: ((info.nFileIndexHigh as u64) << 32) | info.nFileIndexLow as u64,
    })
}

pub fn protected(path: &Path) -> bool {
    let folded = dunce::simplified(path)
        .to_string_lossy()
        .replace('/', "\\")
        .to_lowercase();
    let original = Path::new("C:\\Codex\\ORGANISATION");
    let mut roots = vec![original.to_path_buf()];
    if let Ok(resolved) = dunce::canonicalize(original) {
        roots.push(resolved);
    }
    roots.iter().any(|root| {
        let root = dunce::simplified(root).to_string_lossy().to_lowercase();
        folded == root || folded.starts_with(&(root + "\\"))
    }) || path.components().any(|part| {
        part.as_os_str()
            .to_string_lossy()
            .to_lowercase()
            .starts_with("com.local.organisation")
    })
}

#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

#[cfg(windows)]
mod app {
    use std::{ffi::c_void, os::windows::ffi::OsStrExt, ptr::null_mut};

    type Handle = *mut c_void;
    type WParam = usize;
    type LParam = isize;
    type LResult = isize;
    const WS_OVERLAPPEDWINDOW: u32 = 0x00cf0000;
    const WS_CHILD: u32 = 0x40000000;
    const WS_VISIBLE: u32 = 0x10000000;
    const WS_EX_LAYOUTRTL: u32 = 0x00400000;
    const SS_RIGHT: u32 = 2;
    const WM_DESTROY: u32 = 2;
    const WM_SETFONT: u32 = 0x0030;
    const DEFAULT_GUI_FONT: i32 = 17;
    const COLOR_WINDOW: usize = 5;
    const IDC_ARROW: usize = 32512;
    const SW_SHOW: i32 = 5;
    const WINDOW_TITLE: &str = "PaastaCode | پیش‌نمایش بومی ویندوز";
    const STATUS_TEXT: &str = "این نمونه مستقل است و گفتگوها یا تنظیمات فعلی را تغییر نمی‌دهد.";

    #[repr(C)]
    struct Class {
        style: u32,
        window_proc: Option<unsafe extern "system" fn(Handle, u32, WParam, LParam) -> LResult>,
        cls_extra: i32,
        wnd_extra: i32,
        instance: Handle,
        icon: Handle,
        cursor: Handle,
        background: Handle,
        menu: *const u16,
        name: *const u16,
    }
    #[repr(C)]
    struct Message {
        window: Handle,
        message: u32,
        w_param: WParam,
        l_param: LParam,
        time: u32,
        x: i32,
        y: i32,
        private: u32,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(name: *const u16) -> Handle;
    }
    #[link(name = "gdi32")]
    extern "system" {
        fn GetStockObject(index: i32) -> Handle;
    }
    #[link(name = "user32")]
    extern "system" {
        fn RegisterClassW(class: *const Class) -> u16;
        fn CreateWindowExW(
            extra: u32,
            class: *const u16,
            title: *const u16,
            style: u32,
            x: i32,
            y: i32,
            width: i32,
            height: i32,
            parent: Handle,
            menu: Handle,
            instance: Handle,
            param: Handle,
        ) -> Handle;
        fn DefWindowProcW(window: Handle, message: u32, w: WParam, l: LParam) -> LResult;
        fn SendMessageW(window: Handle, message: u32, w: WParam, l: LParam) -> LResult;
        fn PostQuitMessage(value: i32);
        fn LoadCursorW(instance: Handle, cursor: usize) -> Handle;
        fn ShowWindow(window: Handle, command: i32) -> i32;
        fn GetWindowTextW(window: Handle, text: *mut u16, count: i32) -> i32;
        fn GetMessageW(message: *mut Message, window: Handle, min: u32, max: u32) -> i32;
        fn TranslateMessage(message: *const Message) -> i32;
        fn DispatchMessageW(message: *const Message) -> LResult;
        fn DestroyWindow(window: Handle) -> i32;
        fn IsWindowVisible(window: Handle) -> i32;
    }

    fn wide(s: &str) -> Vec<u16> {
        std::ffi::OsStr::new(s).encode_wide().chain([0]).collect()
    }
    unsafe extern "system" fn wnd_proc(
        window: Handle,
        signal: u32,
        w: WParam,
        l: LParam,
    ) -> LResult {
        if signal == WM_DESTROY {
            PostQuitMessage(0);
            return 0;
        }
        DefWindowProcW(window, signal, w, l)
    }
    unsafe fn window_text_matches(window: Handle, expected: &str) -> bool {
        let mut buffer = [0; 512];
        let len = GetWindowTextW(window, buffer.as_mut_ptr(), buffer.len() as i32);
        len > 0 && String::from_utf16_lossy(&buffer[..len as usize]) == expected
    }

    pub fn run() -> Result<(), ()> {
        let smoke = match std::env::args_os().skip(1).collect::<Vec<_>>().as_slice() {
            [] => false,
            [flag] if flag == "--smoke-hidden" => true,
            _ => return Err(()),
        };
        // This self-contained process never attaches to an existing app/window or reads a project.
        unsafe {
            let instance = GetModuleHandleW(std::ptr::null());
            if instance.is_null() {
                return Err(());
            }
            let class_name = wide("PaastaCodeRuneMigrationPrototype");
            let class = Class {
                style: 0,
                window_proc: Some(wnd_proc),
                cls_extra: 0,
                wnd_extra: 0,
                instance,
                icon: null_mut(),
                cursor: LoadCursorW(null_mut(), IDC_ARROW),
                background: (COLOR_WINDOW + 1) as Handle,
                menu: std::ptr::null(),
                name: class_name.as_ptr(),
            };
            if RegisterClassW(&class) == 0 {
                return Err(());
            }
            let owner = CreateWindowExW(
                WS_EX_LAYOUTRTL,
                class_name.as_ptr(),
                wide(WINDOW_TITLE).as_ptr(),
                WS_OVERLAPPEDWINDOW,
                140,
                140,
                585,
                218,
                null_mut(),
                null_mut(),
                instance,
                null_mut(),
            );
            if owner.is_null() {
                return Err(());
            }
            let status = CreateWindowExW(
                0,
                wide("STATIC").as_ptr(),
                wide(STATUS_TEXT).as_ptr(),
                WS_VISIBLE | WS_CHILD | SS_RIGHT,
                22,
                38,
                510,
                74,
                owner,
                null_mut(),
                instance,
                null_mut(),
            );
            if status.is_null() {
                DestroyWindow(owner);
                return Err(());
            }
            SendMessageW(
                status,
                WM_SETFONT,
                GetStockObject(DEFAULT_GUI_FONT) as WParam,
                1,
            );
            if smoke {
                let proof = IsWindowVisible(owner) == 0
                    && window_text_matches(owner, WINDOW_TITLE)
                    && window_text_matches(status, STATUS_TEXT)
                    && DestroyWindow(owner) != 0;
                return proof.then_some(()).ok_or(());
            }
            ShowWindow(owner, SW_SHOW);
            let mut message: Message = std::mem::zeroed();
            loop {
                match GetMessageW(&mut message, null_mut(), 0, 0) {
                    -1 => return Err(()),
                    0 => return Ok(()),
                    _ => {
                        TranslateMessage(&message);
                        DispatchMessageW(&message);
                    }
                }
            }
        }
    }
}

fn main() {
    #[cfg(windows)]
    if app::run().is_ok() {
        return;
    }
    std::process::exit(1);
}

use super::{Files, InputEvent, PreviewFrame, PreviewResult};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Read, Write},
    os::windows::{fs::MetadataExt, io::AsRawHandle, process::CommandExt},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use windows::Win32::{
    Foundation::{CloseHandle, HANDLE},
    System::{Diagnostics::ToolHelp::*, JobObjects::*, Threading::*},
};

const START: Duration = Duration::from_secs(20);
const STEP: Duration = Duration::from_secs(4);
const IDLE: Duration = Duration::from_secs(35);
const TOTAL: Duration = Duration::from_secs(180);
const MAX_LINE: u64 = 1_400_000;
const REPARSE: u32 = 0x400;

#[derive(Default, Clone)]
pub(super) struct Registry(Arc<Mutex<Option<Arc<Session>>>>);

struct Session {
    label: String,
    token: String,
    dimensions: (u32, u32),
    created: Instant,
    last: Mutex<Instant>,
    job: Mutex<Option<Job>>,
    closed: AtomicBool,
    alive: AtomicBool,
    request: mpsc::SyncSender<Request>,
    inflight: Mutex<()>,
}

struct Request(Value, mpsc::SyncSender<PreviewResult<Frame>>);

#[derive(Deserialize)]
struct Reply {
    ok: bool,
    jpeg: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
    error: Option<String>,
}

struct Frame(String, u32, u32);

struct Job(isize);

impl Drop for Job {
    fn drop(&mut self) {
        // KILL_ON_JOB_CLOSE does not wait for the worker or page JavaScript to exit.
        unsafe {
            let _ = CloseHandle(HANDLE(self.0 as *mut _));
        }
    }
}

impl Job {
    fn attach(child: &Child) -> PreviewResult<Self> {
        unsafe {
            let handle = CreateJobObjectW(None, None).map_err(|_| "preview_unavailable")?;
            let owned = Self(handle.0 as isize);
            let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
                | JOB_OBJECT_LIMIT_ACTIVE_PROCESS
                | JOB_OBJECT_LIMIT_PROCESS_MEMORY
                | JOB_OBJECT_LIMIT_JOB_MEMORY;
            limits.BasicLimitInformation.ActiveProcessLimit = 16;
            limits.ProcessMemoryLimit = 512 * 1024 * 1024;
            limits.JobMemoryLimit = 896 * 1024 * 1024;
            SetInformationJobObject(
                handle,
                JobObjectExtendedLimitInformation,
                &limits as *const _ as *const _,
                std::mem::size_of_val(&limits) as u32,
            )
            .map_err(|_| "preview_unavailable")?;
            AssignProcessToJobObject(handle, HANDLE(child.as_raw_handle()))
                .map_err(|_| "preview_unavailable")?;
            Ok(owned)
        }
    }
}

// std::process does not expose the primary thread. A newly suspended process
// has exactly one owned thread; never allow an unassigned worker to run.
fn resume_primary(pid: u32) -> PreviewResult<()> {
    const ERR: &str = "preview_unavailable";
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0).map_err(|_| ERR)?;
        let result = (|| {
            let mut row = THREADENTRY32 {
                dwSize: std::mem::size_of::<THREADENTRY32>() as u32,
                ..Default::default()
            };
            Thread32First(snap, &mut row).map_err(|_| ERR)?;
            let mut found = None;
            loop {
                if row.th32OwnerProcessID == pid && found.replace(row.th32ThreadID).is_some() {
                    return Err(ERR);
                }
                row.dwSize = std::mem::size_of::<THREADENTRY32>() as u32;
                if Thread32Next(snap, &mut row).is_err() {
                    break;
                }
            }
            let handle =
                OpenThread(THREAD_SUSPEND_RESUME, false, found.ok_or(ERR)?).map_err(|_| ERR)?;
            let count = ResumeThread(handle);
            let _ = CloseHandle(handle);
            (count == 1).then_some(()).ok_or(ERR)
        })();
        let _ = CloseHandle(snap);
        result
    }
}

fn executable(resource: &Path) -> PreviewResult<PathBuf> {
    let dir = resource.join("browser-workbench");
    let exe = dir.join("space-preview.exe");
    for path in [&dir, &exe] {
        let meta = path.symlink_metadata().map_err(|_| "preview_unavailable")?;
        if meta.file_attributes() & REPARSE != 0 {
            return Err("preview_unavailable");
        }
    }
    if !dir.is_dir() || !exe.is_file() {
        return Err("preview_unavailable");
    }
    exe.canonicalize().map_err(|_| "preview_unavailable")
}

impl Session {
    fn stop(&self) {
        self.closed.store(true, Ordering::Release);
        self.job.lock().unwrap_or_else(|e| e.into_inner()).take();
    }

    fn expired(&self) -> bool {
        self.closed.load(Ordering::Acquire)
            || !self.alive.load(Ordering::Acquire)
            || self.created.elapsed() >= TOTAL
            || self.last.lock().map_or(true, |last| last.elapsed() >= IDLE)
    }

    fn frame(&self, value: Value, timeout: Duration) -> PreviewResult<PreviewFrame> {
        let _inflight = self.inflight.try_lock().map_err(|_| "preview_busy")?;
        if self.expired() {
            return Err("preview_expired");
        }
        let (tx, rx) = mpsc::sync_channel(1);
        self.request
            .try_send(Request(value, tx))
            .map_err(|_| "preview_failed")?;
        let Frame(jpeg, width, height) = rx
            .recv_timeout(timeout.min(TOTAL.saturating_sub(self.created.elapsed())))
            .map_err(|err| match err {
                mpsc::RecvTimeoutError::Timeout => "preview_timeout",
                mpsc::RecvTimeoutError::Disconnected => "preview_failed",
            })??;
        if self.expired() {
            return Err("preview_expired");
        }
        *self.last.lock().map_err(|_| "preview_failed")? = Instant::now();
        Ok(PreviewFrame {
            session: self.token.clone(),
            jpeg,
            width,
            height,
        })
    }
}

impl Registry {
    fn get(&self, label: &str, token: &str) -> PreviewResult<Arc<Session>> {
        self.0
            .lock()
            .map_err(|_| "preview_failed")?
            .as_ref()
            .filter(|s| s.label == label && s.token == token)
            .cloned()
            .ok_or("preview_expired")
    }

    fn clear(&self, label: &str, token: Option<&str>) {
        if let Ok(mut slot) = self.0.lock() {
            if slot
                .as_ref()
                .is_some_and(|s| s.label == label && token.is_none_or(|t| t == s.token))
            {
                if let Some(session) = slot.take() {
                    session.stop();
                }
            }
        }
    }

    pub(super) fn close_window(&self, label: &str) {
        self.clear(label, None);
    }

    pub(super) fn close(&self, label: &str, token: &str) -> PreviewResult<()> {
        self.clear(label, Some(token));
        Ok(())
    }

    pub(super) fn open(
        &self,
        resource: &Path,
        label: String,
        entry: String,
        files: Files,
        width: u32,
        height: u32,
    ) -> PreviewResult<PreviewFrame> {
        let exe = executable(resource)?;
        self.open_fixed(
            exe,
            label,
            json!({"op":"open","entry":entry,"files":files,"width":width,"height":height}),
            (width, height),
        )
    }

    fn open_fixed(
        &self,
        exe: PathBuf,
        label: String,
        packet: Value,
        dimensions: (u32, u32),
    ) -> PreviewResult<PreviewFrame> {
        let mut nonce = [0u8; 32];
        getrandom::fill(&mut nonce).map_err(|_| "preview_unavailable")?;
        let (request, incoming) = mpsc::sync_channel(1);
        let now = Instant::now();
        let session = Arc::new(Session {
            label,
            token: base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(nonce),
            dimensions,
            created: now,
            last: Mutex::new(now),
            job: Mutex::new(None),
            closed: AtomicBool::new(false),
            alive: AtomicBool::new(true),
            request,
            inflight: Mutex::new(()),
        });
        {
            let mut slot = self.0.lock().map_err(|_| "preview_failed")?;
            if slot.is_some() {
                return Err("preview_busy");
            }
            *slot = Some(session.clone());
        }
        let registry = self.clone();
        let watch = session.clone();
        let result = (|| {
            thread::Builder::new()
                .spawn(move || {
                    while !watch.expired() {
                        thread::sleep(Duration::from_millis(150));
                    }
                    watch.stop();
                    registry.clear(&watch.label, Some(&watch.token));
                })
                .map_err(|_| "preview_unavailable")?;
            let worker = session.clone();
            thread::Builder::new()
                .spawn(move || {
                    worker_loop(worker.clone(), exe, incoming);
                    worker.alive.store(false, Ordering::Release);
                })
                .map_err(|_| "preview_unavailable")?;
            session.frame(packet, START)
        })();
        if result.is_err() {
            self.clear(&session.label, Some(&session.token));
        }
        result
    }

    pub(super) fn event(
        &self,
        label: &str,
        token: &str,
        event: InputEvent,
    ) -> PreviewResult<PreviewFrame> {
        let session = self.get(label, token)?;
        let (w, h) = session.dimensions;
        if !event.allowed(w, h) {
            return Err("preview_invalid");
        }
        let packet = serde_json::to_value(event).map_err(|_| "preview_invalid")?;
        let result = session.frame(packet, STEP);
        if result.as_ref().is_err_and(|err| *err != "preview_busy") {
            self.clear(label, Some(token));
        }
        result
    }
}

fn worker_loop(session: Arc<Session>, exe: PathBuf, incoming: mpsc::Receiver<Request>) {
    let Ok(Request(packet, tx)) = incoming.recv_timeout(START) else {
        return;
    };
    let mut runtime = match Worker::start(&session, &exe) {
        Ok(x) => x,
        Err(error) => {
            let _ = tx.send(Err(error));
            return;
        }
    };
    runtime.run(&session, (packet, tx), incoming);
    session.stop();
}

struct Worker {
    child: Child,
    _temp: tempfile::TempDir,
}

impl Worker {
    fn start(session: &Session, exe: &Path) -> PreviewResult<Self> {
        let temp = tempfile::Builder::new()
            .prefix("space-preview-")
            .tempdir()
            .map_err(|_| "preview_unavailable")?;
        let root = std::env::var_os("SystemRoot")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .ok_or("preview_unavailable")?;
        let sandbox = temp.path();
        let child = Command::new(exe)
            .current_dir(sandbox)
            .env_clear()
            .env("SystemRoot", &root)
            .env("WINDIR", &root)
            .env("PATH", root.join("System32"))
            .env("TEMP", sandbox)
            .env("TMP", sandbox)
            .env("HOME", sandbox)
            .env("USERPROFILE", sandbox)
            .env("LOCALAPPDATA", sandbox)
            .env("APPDATA", sandbox)
            .env("PLAYWRIGHT_BROWSERS_PATH", "0")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW.0 | CREATE_SUSPENDED.0)
            .spawn()
            .map_err(|_| "preview_unavailable")?;
        let worker = Self { child, _temp: temp };
        let job = Job::attach(&worker.child)?;
        {
            let mut slot = session.job.lock().map_err(|_| "preview_failed")?;
            if session.closed.load(Ordering::Acquire) {
                return Err("preview_expired");
            }
            *slot = Some(job);
            if let Err(error) = resume_primary(worker.child.id()) {
                slot.take();
                return Err(error);
            }
        }
        Ok(worker)
    }

    fn run(
        &mut self,
        session: &Session,
        mut current: (Value, mpsc::SyncSender<PreviewResult<Frame>>),
        incoming: mpsc::Receiver<Request>,
    ) {
        let (Some(mut input), Some(output)) = (self.child.stdin.take(), self.child.stdout.take())
        else {
            return;
        };
        let mut output = BufReader::new(output);
        while !session.expired() {
            let result = exchange(&mut input, &mut output, current.0, session.dimensions);
            let ok = result.is_ok();
            if current.1.send(result).is_err() || !ok {
                return;
            }
            loop {
                if session.expired() || !self.child.try_wait().is_ok_and(|s| s.is_none()) {
                    return;
                }
                match incoming.recv_timeout(Duration::from_millis(150)) {
                    Ok(Request(packet, tx)) => {
                        current = (packet, tx);
                        break;
                    }
                    Err(mpsc::RecvTimeoutError::Disconnected) => return,
                    Err(mpsc::RecvTimeoutError::Timeout) => {}
                }
            }
        }
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn exchange(
    input: &mut impl Write,
    output: &mut impl BufRead,
    payload: Value,
    dimensions: (u32, u32),
) -> PreviewResult<Frame> {
    let err = "preview_failed";
    serde_json::to_writer(&mut *input, &payload).map_err(|_| err)?;
    input
        .write_all(b"\n")
        .and_then(|_| input.flush())
        .map_err(|_| err)?;
    let mut line = Vec::new();
    output
        .take(MAX_LINE + 1)
        .read_until(b'\n', &mut line)
        .map_err(|_| err)?;
    if line.len() as u64 > MAX_LINE || line.last() != Some(&b'\n') {
        return Err(err);
    }
    let reply: Reply = serde_json::from_slice(&line).map_err(|_| err)?;
    if !reply.ok {
        return Err(match reply.error.as_deref() {
            Some("missing_dependency") => "missing_dependency",
            Some("policy_denied") => "policy_denied",
            Some("runtime_unavailable") => "preview_unavailable",
            Some("script_error") => "script_error",
            _ => err,
        });
    }
    let (w, h) = dimensions;
    let jpeg = reply.jpeg.ok_or(err)?;
    if reply.width != Some(w) || reply.height != Some(h) || !valid_jpeg(&jpeg, dimensions) {
        return Err(err);
    }
    Ok(Frame(jpeg, w, h))
}

fn valid_jpeg(jpeg: &str, dims: (u32, u32)) -> bool {
    use image::ImageDecoder;
    let Ok(bytes) = STANDARD.decode(jpeg) else {
        return false;
    };
    if !bytes.starts_with(&[0xff, 0xd8]) || !bytes.ends_with(&[0xff, 0xd9]) {
        return false;
    }
    image::codecs::jpeg::JpegDecoder::new(std::io::Cursor::new(bytes))
        .is_ok_and(|decoder| decoder.dimensions() == dims)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn protocol_caps_and_validates_jpeg_header_and_dimensions() {
        let mut out = Vec::new();
        image::codecs::jpeg::JpegEncoder::new(&mut out)
            .encode(
                &vec![99; 320 * 240 * 3],
                320,
                240,
                image::ExtendedColorType::Rgb8,
            )
            .unwrap();
        let jpeg = STANDARD.encode(out);
        assert!(valid_jpeg(&jpeg, (320, 240)));
        assert!(!valid_jpeg(&jpeg, (321, 240)));
        assert!(!valid_jpeg("data:image/jpeg;base64,invalid", (320, 240)));
        let reply = json!({"ok": true, "jpeg": jpeg, "width": 320, "height": 240});
        let mut good = std::io::Cursor::new(format!("{reply}\n").into_bytes());
        let mut input = Vec::new();
        assert!(exchange(&mut input, &mut good, json!({"op":"frame"}), (320, 240)).is_ok());
        assert_eq!(input, b"{\"op\":\"frame\"}\n");
        let mut over = std::io::Cursor::new(vec![b'x'; MAX_LINE as usize + 2]);
        assert!(exchange(&mut input, &mut over, json!({"op":"frame"}), (320, 240)).is_err());
        let mut diagnostic = std::io::Cursor::new(b"{\"ok\":false,\"error\":\"private text\"}\n");
        assert_eq!(
            exchange(
                &mut input,
                &mut diagnostic,
                json!({"op":"frame"}),
                (320, 240)
            )
            .err(),
            Some("preview_failed")
        );
    }

    // Manually run only after assembling the trusted sidecar bundle. No app or real workspace opens.
    #[test]
    #[ignore = "requires the locally packaged space-preview.exe and Chromium"]
    fn packaged_preview_via_job_and_jsonl() {
        let registry = Registry::default();
        let resource = PathBuf::from(std::env::var_os("PK_SPACE_PREVIEW_RESOURCE").unwrap());
        let entry = "空间.html";
        let html = r#"<!doctype html><style>html,body{margin:0}button{width:150px;height:100px;background:#00f}</style>
        <button id="b">Test</button><script type="module">
        import * as THREE from 'three';
        const r=new THREE.WebGLRenderer(); r.setSize(120,120); document.body.appendChild(r.domElement);
        const s=new THREE.Scene(), c=new THREE.PerspectiveCamera(50,1,0.01,10);
        c.position.z=3;
        const m=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial({color:0x00ff00})); s.add(m);
        r.render(s,c); b.onclick=()=>{m.material.color.set(0xff00ff);r.render(s,c);b.style.background='#f00';};
        </script>"#;
        let frame = registry
            .open(
                &resource,
                "main".into(),
                entry.into(),
                Files::from([(entry.into(), html.into())]),
                320,
                240,
            )
            .unwrap();
        assert_eq!(frame.session.len(), 43);
        assert!(registry
            .event("pet", &frame.session, InputEvent::Frame {})
            .is_err());
        assert!(registry
            .event("main", "wrong", InputEvent::Frame {})
            .is_err());
        let clicked = registry
            .event("main", &frame.session, InputEvent::Click { x: 15, y: 20 })
            .unwrap();
        assert_ne!(frame.jpeg, clicked.jpeg);
        registry.close_window("main");
        assert!(registry
            .event("main", &frame.session, InputEvent::Frame {})
            .is_err());

        let hung = "<script>while (true) {}</script>";
        let start = Instant::now();
        assert!(registry
            .open(
                &resource,
                "main".into(),
                entry.into(),
                Files::from([(entry.into(), hung.into())]),
                320,
                240
            )
            .is_err());
        assert!(start.elapsed() < START + Duration::from_secs(2));
        assert!(registry.0.lock().unwrap().is_none());
    }
}

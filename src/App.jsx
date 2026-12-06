import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import { supabase } from "./supabase.js";
import loginHeroImg from "./assets/platinum-glass/login-hero.webp";
import abstractGlassBg from "./assets/platinum-glass/abstract-glass-background.webp";
import glassPanelsImg from "./assets/platinum-glass/glass-panels-dark.webp";
import studentDashboardImg from "./assets/platinum-glass/student-dashboard.png";
import adminAnalyticsImg from "./assets/platinum-glass/admin-analytics.webp";
import teacherPortalImg from "./assets/platinum-glass/teacher-portal.png";
import crPortalImg from "./assets/platinum-glass/cr-portal.png";
import calendarImg from "./assets/platinum-glass/calendar.png";
import "./style.css";
import "./App.css";

const days = {
  1: "Monday",
  2: "Tuesday",
  3: "Wednesday",
  4: "Thursday",
  5: "Friday",
  6: "Saturday",
};

const teacherMenuIds = [
  "dashboard",
  "timetable",
  "students",
  "reports",
  "analytics",
  "settings",
];

const menuItems = [
  { id: "dashboard", label: "Dashboard" },
  { id: "my-attendance", label: "My Attendance" },
  { id: "timetable", label: "Timetable" },
  { id: "attendance", label: "Attendance", staff: true },
  { id: "students", label: "Students", staff: true },
  { id: "reports", label: "Reports", staff: true },
  { id: "analytics", label: "Analytics", staff: true },
  { id: "settings", label: "Settings" },
  { id: "devices", label: "Device Requests", adminOnly: true },
  { id: "attendance-requests", label: "Attendance Requests", adminOnly: true },
];

const EMAIL_REDIRECT_URL =
  "https://adityamishra-spec.github.io/DDU-AIDS-ATTENDANCE/";

function isWhatsAppInAppBrowser() {
  const ua = navigator.userAgent || "";
  return /WhatsApp/i.test(ua);
}

function openCurrentPageInExternalBrowser() {
  const currentUrl = window.location.href;
  const ua = navigator.userAgent || "";
  const isAndroid = /Android/i.test(ua);

  if (isAndroid) {
    const withoutScheme = currentUrl.replace(/^https?:\/\//i, "");
    window.location.href = `intent://${withoutScheme}#Intent;scheme=https;package=com.android.chrome;end`;
    return;
  }

  window.open(currentUrl, "_blank", "noopener,noreferrer");
}

async function resolveCameraSources(html5QrInstance) {
  // Prefer the browser's rear-camera constraint first. Some Android devices
  // expose camera IDs with labels that do not reliably identify the back lens.
  const sources = [
    { facingMode: { exact: "environment" } },
    { facingMode: "environment" },
  ];

  try {
    if (typeof html5QrInstance?.constructor?.getCameras === "function") {
      const devices = await html5QrInstance.constructor.getCameras();
      if (Array.isArray(devices) && devices.length > 0) {
        const rear = devices.filter((device) =>
          /back|rear|environment|world/i.test(device.label || "")
        );
        const remaining = devices.filter((device) => !rear.includes(device));
        [...rear, ...remaining].forEach((device) => {
          if (device?.id && !sources.some((source) => source === device.id)) {
            sources.push(device.id);
          }
        });
      }
    }
  } catch {
    // If camera enumeration is unavailable, facingMode constraints remain.
  }

  // Last-resort fallback for devices that expose only a front camera.
  sources.push({ facingMode: "user" });
  return sources;
}

function formatTime(value) {
  if (!value) return "—";

  const [h, m] = value.split(":").map(Number);

  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${
    h >= 12 ? "PM" : "AM"
  }`;
}

function formatDate(value) {
  if (!value) return "—";

  return new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getIndiaDate() {
  return new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Kolkata",
  });
}

function percentage(present, total) {
  return total ? Math.round((present / total) * 100) : 0;
}

function Stat({ title, value, color }) {
  return (
    <div className="forge-stat-card">
      <p>{title}</p>
      <h2 style={{ color: color || "inherit" }}>{value}</h2>
    </div>
  );
}

function getDeviceToken() {
  const key = "ddu_aids_device_token_v1";
  let token = localStorage.getItem(key);

  if (!token) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    token = Array.from(bytes, (byte) =>
      byte.toString(16).padStart(2, "0")
    ).join("");
    localStorage.setItem(key, token);
  }

  return token;
}

function getDeviceName() {
  const ua = navigator.userAgent || "Browser device";
  if (/Android/i.test(ua)) return "Android device";
  if (/iPhone|iPad|iPod/i.test(ua)) return "Apple mobile device";
  if (/Windows/i.test(ua)) return "Windows device";
  if (/Macintosh|Mac OS/i.test(ua)) return "Mac device";
  if (/Linux/i.test(ua)) return "Linux device";
  return "Browser device";
}

function StudentQrScanner({ onScan, disabled, studentKey = "anon" }) {
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [startingCamera, setStartingCamera] = useState(false);
  const [showExternalBrowserBtn, setShowExternalBrowserBtn] = useState(false);
  const onScanRef = useRef(onScan);
  const isWA = isWhatsAppInAppBrowser();

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!cameraActive || disabled) return undefined;

    let scanner;
    let stopped = false;
    const elementId = "student-qr-camera-reader";

    const stopAndClear = async () => {
      try {
        if (scanner?.isScanning) {
          await scanner.stop();
        }
      } catch {
        // ignore stop errors
      }
      try {
        await scanner?.clear();
      } catch {
        // ignore clear errors
      }
    };

    const start = async () => {
      setStartingCamera(true);
      setCameraError("");
      setShowExternalBrowserBtn(false);

      if (!window.isSecureContext) {
        setCameraError("Live camera ke liye HTTPS zaroori hai.");
        setStartingCamera(false);
        setCameraActive(false);
        return;
      }

      try {
        scanner = new Html5Qrcode(elementId, {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          useBarCodeDetectorIfSupported: false, // Purane Android webviews mein consistent decoding ke liye
          verbose: false,
        });

        const sources = await resolveCameraSources(scanner);
        let startedSuccessfully = false;
        let lastErr = null;

        const onDecoded = async (decodedText) => {
          if (stopped) return;
          const cleanToken = (decodedText || "").trim();
          if (!cleanToken) return;

          // Client-side rapid duplicate/replay guard per student & token
          const lockKey = `ddu_qr_scan_guard_${studentKey}_${cleanToken.slice(0, 48)}`;
          const prevTime = Number(localStorage.getItem(lockKey) || "0");
          const now = Date.now();
          if (prevTime && now - prevTime < 20000) {
            setCameraError(
              "Yeh QR scan abhi-abhi process ho chuka hai. Duplicate/proxy scan block kiya gaya hai."
            );
            return;
          }

          stopped = true;
          localStorage.setItem(lockKey, String(now));
          await stopAndClear();
          setCameraActive(false);
          onScanRef.current(cleanToken);
        };

        for (const source of sources) {
          if (stopped) break;
          try {
            await scanner.start(
              source,
              {
                fps: 10,
                qrbox: (viewfinderWidth, viewfinderHeight) => {
                  const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
                  const size = Math.max(180, Math.min(260, Math.floor(minEdge * 0.72)));
                  return { width: size, height: size };
                },
                aspectRatio: 1,
              },
              onDecoded,
              () => {}
            );
            startedSuccessfully = true;
            break;
          } catch (err) {
            lastErr = err;
          }
        }

        if (!startedSuccessfully && !stopped) {
          throw lastErr || new Error("Camera start nahi ho paya.");
        }
      } catch (err) {
        if (!stopped) {
          const msg = err?.message || "Camera start nahi ho paya.";
          setCameraError(
            isWA
              ? `${msg} Agar WhatsApp browser camera block kar raha hai to Chrome mein open karein.`
              : `${msg} Browser settings mein camera permission allow karein.`
          );
          setShowExternalBrowserBtn(true);
          setCameraActive(false);
        }
      } finally {
        if (!stopped) {
          setStartingCamera(false);
        }
      }
    };

    start();

    return () => {
      stopped = true;
      setStartingCamera(false);
      stopAndClear();
    };
  }, [cameraActive, disabled, isWA, studentKey]);

  return (
    <div className="forge-qr-box">
      <div id="student-qr-camera-reader" />
      {cameraError && <p className="forge-alert-err">{cameraError}</p>}

      {showExternalBrowserBtn && (
        <div className="forge-actions">
          <button
            type="button"
            className="forge-btn-ghost"
            onClick={openCurrentPageInExternalBrowser}
          >
            Open in Chrome Browser
          </button>
        </div>
      )}

      {!cameraActive ? (
        <button
          type="button"
          className="forge-btn-primary"
          onClick={() => {
            setCameraError("");
            setShowExternalBrowserBtn(false);
            setCameraActive(true);
          }}
          disabled={disabled || startingCamera}
        >
          {startingCamera ? "Starting Camera..." : "Scan QR via Live Camera"}
        </button>
      ) : (
        <button
          type="button"
          className="forge-btn-ghost"
          onClick={() => {
            setCameraActive(false);
            setStartingCamera(false);
          }}
          disabled={startingCamera}
        >
          Stop Camera
        </button>
      )}

      <p className="forge-hint">
        Strictly live camera QR scan only (no external QR app or gallery upload needed).
        {isWA ? " WhatsApp browser detected: if camera is blocked, tap Open in Chrome." : ""}
      </p>
    </div>
  );
}


function StudentAttendanceChart({ records }) {
  const byDate = useMemo(() => {
    const grouped = {};
    records.forEach((record) => {
      const date = record.attendance_sessions?.session_date;
      if (!date || record.attendance_sessions?.is_open) return;
      grouped[date] ||= { present: 0, absent: 0 };
      if (record.status === "present") grouped[date].present += 1;
      if (record.status === "absent") grouped[date].absent += 1;
    });
    return Object.entries(grouped).sort(([a], [b]) => a.localeCompare(b)).slice(-8).map(([date, counts]) => ({ date, ...counts }));
  }, [records]);
  const max = Math.max(1, ...byDate.map((d) => d.present + d.absent));
  return (
    <div className="student-chart">
      <div className="student-chart-head"><div><span className="forge-eyebrow">ATTENDANCE TREND</span><h3>Recent class records</h3></div><div className="chart-legend"><span><i className="legend-present" /> Present</span><span><i className="legend-absent" /> Absent</span></div></div>
      {byDate.length ? <div className="student-bars" role="img" aria-label="Recent present and absent attendance records">
        {byDate.map((item) => <div className="student-bar-group" key={item.date}><div className="student-bar-stack" title={`${item.present} present, ${item.absent} absent`}><span className="student-bar-present" style={{ height: `${Math.max(item.present ? 8 : 0, (item.present / max) * 100)}%` }} /><span className="student-bar-absent" style={{ height: `${Math.max(item.absent ? 8 : 0, (item.absent / max) * 100)}%` }} /></div><small>{new Date(`${item.date}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</small></div>)}
      </div> : <p className="forge-empty-note">Your attendance chart will appear once class records are available.</p>}
    </div>
  );
}

function StudentAttendanceCalendar({ records }) {
  const [month, setMonth] = useState(() => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), 1); });
  const recordMap = useMemo(() => {
    const map = {};
    records.forEach((record) => {
      const date = record.attendance_sessions?.session_date;
      if (!date || record.attendance_sessions?.is_open) return;
      map[date] ||= { present: 0, absent: 0 };
      if (record.status === "present") map[date].present += 1;
      if (record.status === "absent") map[date].absent += 1;
    });
    return map;
  }, [records]);
  const year = month.getFullYear(), monthIndex = month.getMonth();
  const firstDay = new Date(year, monthIndex, 1).getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells = [...Array(firstDay).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  return <div className="student-calendar-card">
    <div className="student-chart-head"><div className="calendar-title-wrap"><img src={calendarImg} alt="" /><div><span className="forge-eyebrow">MONTHLY OVERVIEW</span><h3>Attendance calendar</h3></div></div><div className="calendar-controls"><button type="button" aria-label="Previous month" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}>‹</button><strong>{month.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</strong><button type="button" aria-label="Next month" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}>›</button></div></div>
    <div className="student-calendar-grid">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <span className="calendar-weekday" key={day}>{day}</span>)}{cells.map((day, index) => { if (!day) return <span className="calendar-day empty" key={`empty-${index}`} />; const key = `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`; const entry = recordMap[key]; const status = entry ? (entry.present && entry.absent ? "mixed" : entry.present ? "present" : "absent") : ""; return <span className={`calendar-day ${status}`} key={key} title={entry ? `${entry.present} present · ${entry.absent} absent` : "No record"}>{day}</span>; })}</div>
    <div className="calendar-legend"><span><i className="legend-present" /> Present</span><span><i className="legend-absent" /> Absent</span><span><i className="legend-none" /> No record</span></div>
  </div>;
}

function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  const [active, setActive] = useState("dashboard");
  const [theme, setTheme] = useState(() => localStorage.getItem("ddu-aids-theme") || "dark");

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("ddu-aids-theme", theme);
  }, [theme]);

  const [students, setStudents] = useState([]);
  const [timetable, setTimetable] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [allRecords, setAllRecords] = useState([]);
  const [myAttendance, setMyAttendance] = useState([]);

  // TEACHER PORTAL DATA
  const [teacherSubjects, setTeacherSubjects] = useState([]);
  const [teacherReports, setTeacherReports] = useState({});
  const [teacherSubjectSelected, setTeacherSubjectSelected] =
    useState("");

  // ADMIN TEACHER LINKING
  const [teachers, setTeachers] = useState([]);
  const [linkTeacherEmail, setLinkTeacherEmail] = useState("");
  const [linkTeacherId, setLinkTeacherId] = useState("");

  const [selectedSession, setSelectedSession] = useState("");
  const [search, setSearch] = useState("");

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [signupName, setSignupName] = useState("");
  const [signupPhone, setSignupPhone] = useState("");
  const [signupType, setSignupType] = useState("student");
  const [isSignup, setIsSignup] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");

  // REGISTERED DEVICE SECURITY
  const [deviceStatus, setDeviceStatus] = useState("checking");
  const [deviceMessage, setDeviceMessage] = useState("");
  const [deviceUserId, setDeviceUserId] = useState("");
  const [deviceRequests, setDeviceRequests] = useState([]);
  const [verificationRequests, setVerificationRequests] = useState([]);
  const [staffQrToken, setStaffQrToken] = useState("");
  const [staffQrExpiresAt, setStaffQrExpiresAt] = useState("");
  const [staffQrWindowEndsAt, setStaffQrWindowEndsAt] = useState("");
  const [studentQrBusy, setStudentQrBusy] = useState(false);
  const staffQrTimerRef = useRef(null);

  const [newStudentName, setNewStudentName] = useState("");
  const [newStudentPhone, setNewStudentPhone] = useState("");
  const [newSubject, setNewSubject] = useState("");
  const [customSubject, setCustomSubject] = useState("");
  const [customDate, setCustomDate] = useState(getIndiaDate());
  const [customStartTime, setCustomStartTime] = useState("");
  const [customEndTime, setCustomEndTime] = useState("");
  const [customLocation, setCustomLocation] = useState("");

  const [linkEmail, setLinkEmail] = useState("");
  const [linkStudentId, setLinkStudentId] = useState("");

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const role = profile?.role || "student";
  const isStaff = role === "admin" || role === "cr";
  const isAdmin = role === "admin";
  const isTeacher = role === "teacher";
  const canViewData = isStaff || isTeacher;

  const isUnauthorizedAditya =
    session?.user?.user_metadata?.full_name?.trim().toLowerCase() ===
      "aditya" &&
    role !== "admin";

  const present = attendanceRecords.filter(
    (item) => item.status === "present"
  ).length;

  const absent = attendanceRecords.filter(
    (item) => item.status === "absent"
  ).length;

  const notMarked = Math.max(0, students.length - present - absent);

  const selectedTeacherReport =
    teacherReports[teacherSubjectSelected] || [];

  const filteredStudents = useMemo(() => {
    const q = search.toLowerCase();

    return students.filter(
      (s) =>
        s.name?.toLowerCase().includes(q) ||
        (!isTeacher && s.mobile_number?.includes(q))
    );
  }, [students, search, isTeacher]);

  const closedSessions = useMemo(
    () => sessions.filter((s) => !s.is_open),
    [sessions]
  );

  const todaySessions = useMemo(() => {
    const today = getIndiaDate();

    return sessions.filter(
      (s) => s.session_date === today && s.is_open
    );
  }, [sessions]);

  const studentAnalytics = useMemo(() => {
    if (isTeacher) {
      return selectedTeacherReport.map((r) => {
        const total = Number(r.total_sessions || 0);
        const attended = Number(r.present_sessions || 0);

        return {
          id: r.student_id,
          name: r.student_name,
          total,
          attended,
          missed: Math.max(0, total - attended),
          percentage: Number(r.attendance_percentage || 0),
        };
      });
    }

    return students.map((student) => {
      const total = closedSessions.length;

      const studentRecords = allRecords.filter(
        (r) =>
          r.student_id === student.id &&
          r.attendance_sessions &&
          !r.attendance_sessions.is_open
      );

      const attended = studentRecords.filter(
        (r) => r.status === "present"
      ).length;

      return {
        ...student,
        total,
        attended,
        missed: Math.max(0, total - attended),
        percentage: percentage(attended, total),
      };
    });
  }, [
    isTeacher,
    selectedTeacherReport,
    students,
    closedSessions,
    allRecords,
  ]);

  const subjectAnalytics = useMemo(() => {
    if (isTeacher) {
      return Object.entries(teacherReports).map(([subject, rows]) => {
        const totalSessions = Number(rows[0]?.total_sessions || 0);

        const presentCount = rows.reduce(
          (sum, r) => sum + Number(r.present_sessions || 0),
          0
        );

        const possibleCount = totalSessions * rows.length;

        return {
          subject,
          total: totalSessions,
          present: presentCount,
          possible: possibleCount,
          percentage: percentage(presentCount, possibleCount),
        };
      });
    }

    const result = {};

    closedSessions.forEach((s) => {
      if (!result[s.subject]) {
        result[s.subject] = {
          total: 0,
          present: 0,
        };
      }

      result[s.subject].total += 1;
    });

    allRecords.forEach((r) => {
      if (
        r.status === "present" &&
        r.attendance_sessions &&
        !r.attendance_sessions.is_open &&
        result[r.attendance_sessions.subject]
      ) {
        result[r.attendance_sessions.subject].present += 1;
      }
    });

    return Object.entries(result).map(([subject, values]) => {
      const possible = values.total * students.length;

      return {
        subject,
        ...values,
        possible,
        percentage: percentage(values.present, possible),
      };
    });
  }, [
    isTeacher,
    teacherReports,
    closedSessions,
    allRecords,
    students.length,
  ]);

  const myClosedRecords = myAttendance.filter(
    (r) => r.attendance_sessions && !r.attendance_sessions.is_open
  );

  const myPresent = myClosedRecords.filter(
    (r) => r.status === "present"
  ).length;

  const myPercentage = percentage(
    myPresent,
    myClosedRecords.length
  );

  useEffect(() => {
    let mounted = true;

    async function initialize() {
      const { data, error } = await supabase.auth.getSession();

      if (error) {
        setError(error.message);
      }

      if (mounted && data?.session) {
        setSession(data.session);
        await loadProfile(data.session.user.id);
      }

      if (mounted) {
        setLoading(false);
      }
    }

    initialize();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (event === "PASSWORD_RECOVERY") {
        setRecoveryMode(true);
        setForgotMode(false);
        setError("");
        setMessage("Choose a new password for your account.");
      }
      setSession(newSession);

      if (!newSession) {
        setDeviceStatus("checking");
        setDeviceMessage("");
        setDeviceUserId("");
        setDeviceRequests([]);
        setRecoveryMode(false);
        setForgotMode(false);
        setProfile(null);
        setStudents([]);
        setTimetable([]);
        setSessions([]);
        setAttendanceRecords([]);
        setAllRecords([]);
        setMyAttendance([]);
        setTeacherSubjects([]);
        setTeacherReports({});
        setTeacherSubjectSelected("");
        setTeachers([]);
        setSelectedSession("");
        setActive("dashboard");
      } else {
        setTimeout(() => {
          loadProfile(newSession.user.id);
        }, 0);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session || !profile) return;
    if (!recoveryMode && deviceUserId !== session.user.id) return;
    if (!recoveryMode && !["approved", "exempt"].includes(deviceStatus)) return;

    let refreshing = false;

    async function refreshData() {
      if (refreshing) return;

      refreshing = true;

      try {
        const tasks = [loadTimetable(), loadSessions()];

        if (isStaff) {
          tasks.push(loadStudents());
          tasks.push(loadAllRecords());
        }

        if (isTeacher) {
          tasks.push(loadTeacherReports());
        }

        if (isAdmin) {
          tasks.push(loadTeachers());
          tasks.push(loadDeviceRequests());
        }

        if (profile.student_id && !isTeacher) {
          tasks.push(loadMyAttendance());
        }

        if (selectedSession && isStaff) {
          tasks.push(loadAttendanceRecords(selectedSession));
        }

        await Promise.all(tasks);
      } finally {
        refreshing = false;
      }
    }

    refreshData();

    const refreshTimer = setInterval(refreshData, 15000);

    return () => clearInterval(refreshTimer);
  }, [
    session?.user?.id,
    profile?.id,
    profile?.student_id,
    profile?.role,
    selectedSession,
    deviceUserId,
    deviceStatus,
    recoveryMode,
  ]);

  useEffect(() => {
    if (selectedSession && isStaff) {
      loadAttendanceRecords(selectedSession);
    } else {
      setAttendanceRecords([]);
    }
  }, [selectedSession, isStaff]);

  async function loadProfile(userId) {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, role, student_id, teacher_id")
      .eq("id", userId)
      .maybeSingle();

    if (error) {
      setError(error.message);
      return;
    }

    setProfile(data);
  }

  useEffect(() => {
    if (!session?.user?.id || !profile?.id) return;
    if (recoveryMode) return;

    let cancelled = false;
    let checking = false;
    const userId = session.user.id;

    async function verifyDevice() {
      if (checking) return;
      checking = true;
      setDeviceUserId("");
      setDeviceStatus("checking");
      setDeviceMessage("");

      if (profile.role === "admin" || profile.role === "cr") {
        if (!cancelled) {
          setDeviceUserId(userId);
          setDeviceStatus("exempt");
        }
        return;
      }

      try {
        const { data, error } = await supabase.rpc(
          "register_or_check_my_device",
          {
            p_device_token: getDeviceToken(),
            p_device_name: getDeviceName(),
          }
        );

        if (error) throw error;
        const result = Array.isArray(data) ? data[0] : data;
        const status = result?.status;

        if (!["approved", "pending", "rejected", "exempt"].includes(status)) {
          throw new Error(result?.message || "Could not verify this device.");
        }

        if (!cancelled) {
          setDeviceUserId(userId);
          setDeviceStatus(status);
          setDeviceMessage(
            result?.message ||
              (status === "approved"
                ? "This device is approved."
                : "This device is waiting for Admin approval.")
          );
        }
      } catch (err) {
        if (!cancelled) {
          setDeviceUserId(userId);
          setDeviceStatus("error");
          setDeviceMessage(err.message || "Device verification failed.");
        }
      } finally {
        checking = false;
      }
    }

    verifyDevice();
    return () => {
      cancelled = true;
    };
  }, [session?.user?.id, profile?.id, profile?.role, recoveryMode]);

  async function handleAuth(event) {
    event.preventDefault();

    setBusy(true);
    setError("");
    setMessage("");

    try {
      if (isSignup) {
        const { data, error } = await supabase.auth.signUp({
          email: loginEmail.trim(),
          password: loginPassword,
          options: {
            emailRedirectTo: EMAIL_REDIRECT_URL,
            data: {
              full_name: signupName.trim(),
              phone: signupPhone.trim(),
              account_type: signupType,
            },
          },
        });

        if (error) throw error;

        setMessage(
          data.session
            ? signupType === "teacher"
              ? "Teacher registration successful. Admin must link your account before Teacher access is activated."
              : "Registration successful!"
            : "Registration successful. Please confirm your email if required. Admin linking is required for Teacher access."
        );
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: loginEmail.trim(),
          password: loginPassword,
        });

        if (error) throw error;

        setMessage("Login successful!");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotPassword(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(
        loginEmail.trim(),
        { redirectTo: EMAIL_REDIRECT_URL }
      );
      if (error) throw error;
      setMessage(
        "If an account exists for this email, a password reset link has been sent."
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordUpdate(event) {
    event.preventDefault();
    setError("");
    setMessage("");

    if (newPassword.length < 6) {
      setError("Password must be at least 6 characters long.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (error) throw error;

      setRecoveryMode(false);
      setNewPassword("");
      setConfirmNewPassword("");
      setMessage("Password updated successfully. You can now continue.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function loadDeviceRequests() {
    if (!isAdmin) return;
    const { data, error } = await supabase.rpc("admin_list_user_devices");
    if (error) {
      setError("Device requests: " + error.message);
      return;
    }
    setDeviceRequests(data || []);
  }

  async function reviewDevice(deviceId, action) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const functionName =
        action === "approve"
          ? "admin_approve_user_device"
          : "admin_reject_user_device";
      const { error } = await supabase.rpc(functionName, {
        p_device_id: deviceId,
      });
      if (error) throw error;
      setMessage(
        action === "approve"
          ? "Device approved successfully."
          : "Device request rejected."
      );
      await loadDeviceRequests();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    await supabase.auth.signOut();

    setProfile(null);
    setSession(null);
    setActive("dashboard");
    setMessage("");
    setError("");
  }

  async function getMyTeacherSubjects() {
    if (!profile?.id) return [];

    const { data, error } = await supabase
      .from("teacher_subjects")
      .select("subject_code")
      .eq("teacher_id", profile.id);

    if (error) {
      setError("Teacher subjects: " + error.message);
      return [];
    }

    return [...new Set((data || []).map((r) => r.subject_code))];
  }

  async function loadTeacherReports() {
    if (!isTeacher || !profile?.id) return;

    try {
      const subjects = await getMyTeacherSubjects();

      setTeacherSubjects(subjects);

      const entries = await Promise.all(
        subjects.map(async (subject) => {
          const { data, error } = await supabase.rpc(
            "teacher_subject_attendance",
            {
              p_subject_code: subject,
            }
          );

          if (error) {
            throw new Error(`${subject}: ${error.message}`);
          }

          return [subject, data || []];
        })
      );

      const reports = Object.fromEntries(entries);

      setTeacherReports(reports);

      const selected =
        teacherSubjectSelected &&
        subjects.includes(teacherSubjectSelected)
          ? teacherSubjectSelected
          : subjects[0] || "";

      setTeacherSubjectSelected(selected);

      const rows = reports[selected] || [];

      setStudents(
        rows.map((r) => ({
          id: r.student_id,
          name: r.student_name,
        }))
      );
    } catch (err) {
      setError("Teacher reports: " + err.message);
    }
  }

  async function loadStudents() {
    if (isTeacher) {
      await loadTeacherReports();
      return;
    }

    const { data, error } = await supabase
      .from("students")
      .select("id, name, mobile_number, created_at")
      .order("name");

    if (error) {
      setError(error.message);
      return;
    }

    setStudents(data || []);
  }

  async function loadTeachers() {
    if (!isAdmin) return;

    const { data, error } = await supabase
      .from("teachers")
      .select("id, name, mobile_number, subject_codes")
      .order("name");

    if (error) {
      setError("Teacher roster: " + error.message);
      return;
    }

    setTeachers(data || []);
  }

  async function loadTimetable() {
    const { data, error } = await supabase
      .from("class_timetable")
      .select(
        "id, day_of_week, start_time, end_time, subject_code, class_label, room_name, class_location_id"
      )
      .order("day_of_week")
      .order("start_time");

    if (error) {
      setError("Timetable: " + error.message);
      return;
    }

    let rows = data || [];

    if (isTeacher) {
      const mine = await getMyTeacherSubjects();
      rows = rows.filter((r) => mine.includes(r.subject_code));
    }

    setTimetable(rows);
  }

  async function loadSessions() {
    const { data, error } = await supabase
      .from("attendance_sessions")
      .select("id, subject, session_date, is_open, created_by, created_at, is_custom, start_time, end_time, location")
      .order("session_date", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) {
      setError(error.message);
      return;
    }

    let loadedSessions = data || [];

    if (isTeacher) {
      const mine = await getMyTeacherSubjects();
      loadedSessions = loadedSessions.filter((s) =>
        mine.includes(s.subject)
      );
    }

    setSessions(loadedSessions);

    setSelectedSession((current) => {
      const currentExists = loadedSessions.some(
        (s) => s.id === current
      );

      if (currentExists) return current;

      const latestOpen = loadedSessions.find((s) => s.is_open);

      return latestOpen?.id || loadedSessions[0]?.id || "";
    });
  }

  async function loadAttendanceRecords(sessionId) {
    if (!isStaff) return;

    const { data, error } = await supabase
      .from("attendance")
      .select("id, student_id, status, marked_at")
      .eq("session_id", sessionId);

    if (error) {
      setError(error.message);
      return;
    }

    setAttendanceRecords(data || []);
  }

  async function loadAllRecords() {
    if (!isStaff) return;

    const PAGE_SIZE = 1000;
    let allRows = [];
    let from = 0;

    try {
      while (true) {
        const { data, error } = await supabase
          .from("attendance")
          .select(
            "id, student_id, status, marked_at, attendance_sessions(subject, session_date, is_open)"
          )
          .range(from, from + PAGE_SIZE - 1);

        if (error) {
          setError("Analytics data: " + error.message);
          return;
        }

        const rows = data || [];
        allRows = allRows.concat(rows);

        if (rows.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }

      setAllRecords(allRows);
    } catch (err) {
      setError("Analytics data: " + (err?.message || "Unable to load analytics data."));
    }
  }

  async function loadMyAttendance() {
    if (!profile?.student_id || isTeacher) return;

    const { data, error } = await supabase
      .from("attendance")
      .select(
        "id, status, marked_at, attendance_sessions(subject, session_date, is_open)"
      )
      .eq("student_id", profile.student_id)
      .order("marked_at", { ascending: false });

    if (error) {
      setError(error.message);
      return;
    }

    setMyAttendance(data || []);
  }

  async function addStudent(event) {
    event.preventDefault();

    if (!isStaff) return;

    setBusy(true);
    setError("");
    setMessage("");

    const { error } = await supabase.from("students").insert({
      name: newStudentName.trim(),
      mobile_number: newStudentPhone.trim(),
    });

    if (error) {
      setError(error.message);
    } else {
      setMessage("Student added successfully!");

      setNewStudentName("");
      setNewStudentPhone("");

      await loadStudents();
    }

    setBusy(false);
  }

  async function linkStudent(event) {
    event.preventDefault();

    if (!isAdmin) return;

    setBusy(true);
    setError("");
    setMessage("");

    const { data, error } = await supabase.rpc(
      "admin_link_student_by_email",
      {
        p_email: linkEmail.trim(),
        p_student_id: linkStudentId,
      }
    );

    if (error) {
      setError(error.message);
    } else {
      const result = Array.isArray(data) ? data[0] : data;

      if (result?.success === false) {
        setError(result.message || "Account linking failed.");
      } else {
        setMessage(result?.message || "Student account linked!");
        setLinkEmail("");
        setLinkStudentId("");
      }
    }

    setBusy(false);
  }

  async function linkTeacherAccount(event) {
    event.preventDefault();

    if (!isAdmin) return;

    if (!linkTeacherId || !linkTeacherEmail.trim()) {
      setError("Please select a teacher and enter signup email.");
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const { data, error } = await supabase.rpc(
        "admin_link_teacher_by_email",
        {
          p_email: linkTeacherEmail.trim(),
          p_teacher_id: linkTeacherId,
        }
      );

      if (error) throw error;

      const result = Array.isArray(data) ? data[0] : data;

      if (result?.success === false) {
        throw new Error(
          result.message || "Teacher account linking failed."
        );
      }

      setMessage(
        result?.message ||
          "Teacher account linked successfully. Teacher can now log in."
      );

      setLinkTeacherEmail("");
      setLinkTeacherId("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function createAttendanceSession(event) {
    event.preventDefault();

    if (!isStaff) return;

    const subject = newSubject.trim().toUpperCase();

    if (!subject) {
      setError("Please enter a subject name or code.");
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const today = getIndiaDate();

      const { data: existing, error: checkError } = await supabase
        .from("attendance_sessions")
        .select("id, subject, session_date, is_open")
        .eq("subject", subject)
        .eq("session_date", today)
        .limit(1)
        .maybeSingle();

      if (checkError) throw checkError;

      if (existing) {
        setSelectedSession(existing.id);

        setMessage(
          existing.is_open
            ? "An open session for this subject already exists. Selected it."
            : "A session for this subject is already closed today. Duplicate session was not created."
        );

        setNewSubject("");
        return;
      }

      const { data, error } = await supabase
        .from("attendance_sessions")
        .insert({
          subject,
          session_date: today,
          is_open: true,
          created_by: session.user.id,
        })
        .select()
        .single();

      if (error) throw error;

      setMessage("Attendance session created successfully!");
      setNewSubject("");

      await loadSessions();
      setSelectedSession(data.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function createCustomSession(event) {
    event.preventDefault();
    if (!isAdmin) return;

    const subject = customSubject.trim().toUpperCase();
    if (!subject || !customDate || !customStartTime || !customEndTime) {
      setError("Enter a subject, date, start time, and end time.");
      return;
    }
    if (customStartTime >= customEndTime) {
      setError("End time must be later than start time.");
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { data, error } = await supabase.rpc("admin_create_custom_session", {
        p_subject: subject,
        p_session_date: customDate,
        p_start_time: customStartTime,
        p_end_time: customEndTime,
        p_location: customLocation.trim() || null,
      });
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      if (result?.success === false) throw new Error(result.message || "Could not create the custom session.");
      const sessionId = result?.session_id;
      setMessage("Custom session scheduled. It remains closed until an Admin opens it during the scheduled time.");
      setCustomSubject("");
      setCustomStartTime("");
      setCustomEndTime("");
      setCustomLocation("");
      await loadSessions();
      if (sessionId) setSelectedSession(sessionId);
    } catch (err) {
      setError(err.message || "Could not create the custom session.");
    } finally {
      setBusy(false);
    }
  }

  async function openCustomSession(sessionId) {
    if (!isAdmin) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { data, error } = await supabase.rpc("admin_open_custom_session", {
        p_session_id: sessionId,
      });
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      if (result?.success === false) throw new Error(result.message || "Could not open the custom session.");
      setMessage(result?.message || "Custom session opened.");
      await loadSessions();
      setSelectedSession(sessionId);
    } catch (err) {
      setError(err.message || "Could not open the custom session.");
    } finally {
      setBusy(false);
    }
  }

  async function closeSession() {
    if (!isStaff || !selectedSession) return;

    const selected = sessions.find(
      (s) => s.id === selectedSession
    );

    if (!selected?.is_open) {
      setMessage("This session is already closed.");
      return;
    }

    const confirmed = window.confirm(
      "Close this session? Every student not marked Present will be marked Absent. This action cannot be undone."
    );

    if (!confirmed) return;

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const closeRpc = selected.is_custom === true
        ? "admin_close_custom_session"
        : "close_attendance_session";

      const { data, error } = await supabase.rpc(closeRpc, {
        p_session_id: selectedSession,
      });

      if (error) throw error;

      const result = Array.isArray(data) ? data[0] : data;

      if (result?.success === false) {
        throw new Error(
          result.message || "Could not close session."
        );
      }

      setMessage(
        result?.message ||
          `Session closed. ${
            result?.students_marked_absent ?? 0
          } students marked absent.`
      );

      await Promise.all([
        loadSessions(),
        loadAttendanceRecords(selectedSession),
        loadAllRecords(),
        loadMyAttendance(),
      ]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function updateAttendance(studentId, status) {
    if (!isStaff) return;

    if (!selectedSession) {
      setError("Please select an attendance session.");
      return;
    }

    const selected = sessions.find(
      (s) => s.id === selectedSession
    );

    if (!selected?.is_open) {
      setError("This session is closed. Attendance cannot be edited.");
      return;
    }

    setError("");
    setMessage("");

    if (status === "not_marked") {
      const { error } = await supabase
        .from("attendance")
        .delete()
        .eq("session_id", selectedSession)
        .eq("student_id", studentId);

      if (error) {
        setError(error.message);
        return;
      }
    } else {
      const { error } = await supabase
        .from("attendance")
        .upsert(
          {
            session_id: selectedSession,
            student_id: studentId,
            status,
            marked_at: new Date().toISOString(),
          },
          {
            onConflict: "session_id,student_id",
          }
        );

      if (error) {
        setError(error.message);
        return;
      }
    }

    setMessage("Attendance updated!");

    await Promise.all([
      loadAttendanceRecords(selectedSession),
      loadAllRecords(),
    ]);
  }

  const loadStaffQr = useCallback(async (sessionId = selectedSession) => {
    if (!isStaff || !sessionId) return;
    const selected = sessions.find((item) => item.id === sessionId);
    if (!selected?.is_open) {
      setStaffQrToken("");
      if (staffQrTimerRef.current) window.clearTimeout(staffQrTimerRef.current);
      setError("Select an open attendance session to generate its QR.");
      return;
    }
    try {
      const { data, error } = await supabase.rpc("staff_generate_attendance_qr", {
        p_session_id: sessionId,
      });
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      if (result?.success === false || !result?.token) throw new Error(result?.message || "Could not generate QR.");
      setStaffQrToken(result.token);
      setStaffQrExpiresAt(result.expires_at || "");
      setStaffQrWindowEndsAt(result.window_ends_at || "");
      setError("");
      if (staffQrTimerRef.current) window.clearTimeout(staffQrTimerRef.current);
      const nextRefresh = Math.max(250, new Date(result.expires_at).getTime() - Date.now() + 200);
      staffQrTimerRef.current = window.setTimeout(() => loadStaffQr(sessionId), nextRefresh);
    } catch (err) {
      setStaffQrToken("");
      if (staffQrTimerRef.current) window.clearTimeout(staffQrTimerRef.current);
      setError(err.message || "Could not generate attendance QR.");
    }
  }, [isStaff, sessions, selectedSession]);

  async function submitScannedAttendanceQr(token) {
    if (studentQrBusy) return;
    setStudentQrBusy(true);
    setError("");
    setMessage("");
    try {
      const { data, error } = await supabase.rpc("submit_attendance_qr_request", {
        p_token: token,
      });
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      if (result?.success === false) throw new Error(result.message || "QR request was not accepted.");
      setMessage(result?.message || "GREAT!Wait for random verification");
      await loadMyAttendance();
    } catch (err) {
      setError(err.message || "QR scan could not be submitted. Scan the latest QR again.");
    } finally {
      setStudentQrBusy(false);
    }
  }

  useEffect(() => {
    if (!isStaff || active !== "attendance" || !selectedSession) {
      if (staffQrTimerRef.current) window.clearTimeout(staffQrTimerRef.current);
      return undefined;
    }
    const current = sessions.find((item) => item.id === selectedSession);
    if (!current?.is_open) {
      if (staffQrTimerRef.current) window.clearTimeout(staffQrTimerRef.current);
      return undefined;
    }
    loadStaffQr(selectedSession);
    return () => {
      if (staffQrTimerRef.current) window.clearTimeout(staffQrTimerRef.current);
    };
  }, [isStaff, active, selectedSession, sessions, loadStaffQr]);

  async function loadAttendanceVerificationRequests() {
    if (!isAdmin) return;

    const { data, error } = await supabase.rpc(
      "admin_list_attendance_verification_requests"
    );

    if (error) {
      setError("Attendance requests: " + error.message);
      return;
    }

    setVerificationRequests(data || []);
  }

  async function reviewAttendanceVerification(requestId, action) {
    if (!isAdmin) return;

    const note = window.prompt(
      action === "approve"
        ? "Enter verification note (e.g. physically verified in class):"
        : "Enter reason for rejecting this request:"
    );

    if (note === null) return;
    if (!note.trim()) {
      setError("A review note is required for the audit record.");
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const { data, error } = await supabase.rpc(
        "admin_review_attendance_verification_request",
        {
          p_request_id: requestId,
          p_action: action,
          p_review_note: note.trim(),
        }
      );

      if (error) throw error;

      const result = Array.isArray(data) ? data[0] : data;
      if (result?.success === false) {
        throw new Error(result.message || "Could not review the request.");
      }

      setMessage(
        result?.message ||
          (action === "approve"
            ? "Request approved and attendance updated."
            : "Request rejected.")
      );

      await loadAttendanceVerificationRequests();
      if (selectedSession) await loadAttendanceRecords(selectedSession);
      await Promise.all([loadAllRecords(), loadMyAttendance()]);
    } catch (err) {
      setError(err.message || "Could not review the request.");
    } finally {
      setBusy(false);
    }
  }

  function exportCSV() {
    let rows;

    if (isTeacher) {
      rows = [
        ["Student Name", "Subject", "Closed Sessions", "Present", "Absent", "Attendance %"],
        ...studentAnalytics.map((s) => [
          s.name,
          teacherSubjectSelected,
          s.total,
          s.attended,
          s.missed,
          `${s.percentage}%`,
        ]),
      ];
    } else {
      rows = [
        [
          "Student Name",
          "Mobile",
          "Closed Sessions",
          "Present",
          "Absent",
          "Attendance %",
        ],
        ...studentAnalytics.map((s) => [
          s.name,
          s.mobile_number,
          s.total,
          s.attended,
          s.missed,
          `${s.percentage}%`,
        ]),
      ];
    }

    const csv = rows
      .map((row) =>
        row
          .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
          .join(",")
      )
      .join("\n");

    const blob = new Blob([csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = isTeacher
      ? `DDU-${teacherSubjectSelected}-Attendance.csv`
      : "DDU-AIDS-Attendance-Analytics.csv";

    link.click();

    URL.revokeObjectURL(url);
  }

  function changeTeacherSubject(subject) {
    setTeacherSubjectSelected(subject);

    const rows = teacherReports[subject] || [];

    setStudents(
      rows.map((r) => ({
        id: r.student_id,
        name: r.student_name,
      }))
    );

    setSearch("");
  }

  if (loading) {
    return (
      <div className="forge-auth-shell">
        <div className="forge-auth-card">
          <h2>Loading DDU AIDS Portal...</h2>
        </div>
      </div>
    );
  }

  if (recoveryMode) {
    return (
      <div className="forge-auth-shell">
        <div className="forge-auth-card">
          <h1>DDU AIDS</h1>
          <p>Set a new password</p>
          <form onSubmit={handlePasswordUpdate}>
            <label>New Password</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Enter new password"
              minLength={6}
              required
            />
            <label>Confirm New Password</label>
            <input
              type="password"
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              placeholder="Confirm new password"
              minLength={6}
              required
            />
            <button className="forge-btn-primary" disabled={busy}>
              {busy ? "Updating..." : "Update Password"}
            </button>
          </form>
          {message && <p className="forge-alert-ok">{message}</p>}
          {error && <p className="forge-alert-err">{error}</p>}
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="forge-auth-shell forge-auth-shell-login" style={{ backgroundImage: `url(${abstractGlassBg})` }}>
        <div
          className="forge-auth-grid forge-auth-grid-platinum"
          style={{ backgroundImage: `url(${loginHeroImg})` }}
        >
          <section className="forge-auth-visual" aria-hidden="true" />

          <div className="forge-auth-card">
            <div className="forge-card-head">
              <div>
                <h2>{isSignup ? "Create Account" : "Sign In"}</h2>
                <p>DDU B.Tech AI &amp; DS Attendance Portal</p>
              </div>
            </div>

            {forgotMode ? (
              <form onSubmit={handleForgotPassword}>
                <label>Email Address</label>
                <input
                  type="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="Enter your registered email"
                  required
                />
                <button className="forge-btn-primary" disabled={busy}>
                  {busy ? "Please wait..." : "Send Reset Link"}
                </button>
                <p className="forge-switch-line">
                  <button
                    type="button"
                    className="forge-link-btn"
                    onClick={() => {
                      setForgotMode(false);
                      setError("");
                      setMessage("");
                    }}
                  >
                    Back to Login
                  </button>
                </p>
              </form>
            ) : (
              <form onSubmit={handleAuth}>
                {isSignup && (
                  <>
                    <label>Account Type</label>

                    <select
                      value={signupType}
                      onChange={(e) => setSignupType(e.target.value)}
                    >
                      <option value="student">Student</option>
                      <option value="teacher">Teacher</option>
                    </select>

                    <label>Full Name</label>
                    <input
                      value={signupName}
                      onChange={(e) => setSignupName(e.target.value)}
                      placeholder="Enter full name"
                      required
                    />

                    <label>Mobile Number</label>
                    <input
                      type="tel"
                      value={signupPhone}
                      onChange={(e) => setSignupPhone(e.target.value)}
                      placeholder="Enter registered mobile number"
                      required
                    />
                  </>
                )}

                <label>Email Address</label>
                <input
                  type="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="Enter email"
                  required
                />

                <label>Password</label>
                <input
                  type="password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter password"
                  required
                />

                <button className="forge-btn-primary" disabled={busy}>
                  {busy
                    ? "Please wait..."
                    : isSignup
                    ? "Create Account"
                    : "Login"}
                </button>
              </form>
            )}

            {!forgotMode && !isSignup && (
              <p className="forge-forgot-row">
                <button
                  type="button"
                  className="forge-link-btn"
                  onClick={() => {
                    setForgotMode(true);
                    setError("");
                    setMessage("");
                  }}
                >
                  Forgot Password?
                </button>
              </p>
            )}

            {!forgotMode && (
              <p className="forge-switch-line">
                {isSignup
                  ? "Already have an account?"
                  : "New student or teacher?"}{" "}
                <button
                  type="button"
                  className="forge-link-btn"
                  onClick={() => {
                    setIsSignup(!isSignup);
                    setError("");
                    setMessage("");
                  }}
                >
                  {isSignup ? "Login" : "Create Account"}
                </button>
              </p>
            )}

            {message && (
              <p className="forge-alert-ok">{message}</p>
            )}

            {error && (
              <p className="forge-alert-err">{error}</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (session && profile && isUnauthorizedAditya) {
    return (
      <div className="forge-auth-shell">
        <div className="forge-auth-card">
          <h1>DDU AIDS</h1>
          <h2>Access Restricted</h2>
          <p>beta abhi chote hai bade ho jaye fir papa se panga lena</p>
          <button className="forge-btn-primary" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </div>
    );
  }

  if (
    profile &&
    (deviceUserId !== session?.user?.id ||
      !["approved", "exempt"].includes(deviceStatus))
  ) {
    return (
      <div className="forge-auth-shell">
        <div className="forge-auth-card">
          <h1>DDU AIDS</h1>
          <p>Registered Device Security</p>
          <h3>
            {deviceStatus === "pending"
              ? "Waiting for Admin Approval"
              : deviceStatus === "checking"
              ? "Verifying this device..."
              : deviceStatus === "rejected"
              ? "Device Request Rejected"
              : "Device Verification Failed"}
          </h3>
          <p>
            {deviceMessage ||
              "This account can only be used after its registered device is approved."}
          </p>
          <button className="forge-btn-primary" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="forge-shell">
      <aside className="forge-sidebar">
        <div className="forge-sidebar-brand">
          <div>
            <h2>DDU AIDS</h2>
            <p>Attendance Portal</p>
          </div>
        </div>

        <nav>
          {menuItems
            .filter((item) =>
              item.adminOnly
                ? isAdmin
                : isTeacher
                ? teacherMenuIds.includes(item.id)
                : !item.staff || isStaff
            )
            .map((item) => (
              <button
                key={item.id}
                className={active === item.id ? "active" : ""}
                onClick={() => {
                  setActive(item.id);
                  setMessage("");
                  setError("");
                  if (item.id === "attendance-requests") {
                    loadAttendanceVerificationRequests();
                  }
                }}
              >
                {item.label}
              </button>
            ))}
        </nav>

        <div className="forge-sidebar-foot">
          <span className="forge-role-pill">{role.toUpperCase()}</span>
          <button onClick={handleLogout}>Logout</button>
        </div>
      </aside>

      <main className="forge-main">
        <header className="forge-topbar">
          <div>
            <h2>
              {menuItems.find((i) => i.id === active)?.label}
            </h2>
            <p>
              DDU B.Tech Artificial Intelligence &amp; Data Science
            </p>
          </div>
          <div className="forge-topbar-actions">
            <button type="button" className="forge-theme-toggle" onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")} aria-label="Toggle color theme">
              {theme === "dark" ? "☀ Light mode" : "☾ Dark mode"}
            </button>
            <span className="forge-role-pill">{role.toUpperCase()}</span>
          </div>
        </header>

        {message && (
          <div className="forge-alert-ok">{message}</div>
        )}

        {error && (
          <div className="forge-alert-err">{error}</div>
        )}

        {/* DASHBOARD */}
        {active === "dashboard" && (
          <section className="forge-page">
            <div className="forge-banner-frame">
              <img
                src={isTeacher ? teacherPortalImg : isStaff ? adminAnalyticsImg : studentDashboardImg}
                alt="DDU AI & DS Branch Dashboard Banner"
              />
            </div>

            {canViewData ? (
              <>
                <div className="forge-stats">
                  <Stat
                    title="Total Students"
                    value={students.length}
                  />

                  <Stat
                    title={isTeacher ? "Assigned Subjects" : "Open Sessions"}
                    value={
                      isTeacher
                        ? teacherSubjects.length
                        : sessions.filter((s) => s.is_open).length
                    }
                    color="#f59e0b"
                  />

                  <Stat
                    title="Closed Sessions"
                    value={
                      isTeacher
                        ? Number(selectedTeacherReport[0]?.total_sessions || 0)
                        : closedSessions.length
                    }
                  />

                  <Stat
                    title="Below 75%"
                    value={
                      studentAnalytics.filter(
                        (s) =>
                          s.total > 0 && s.percentage < 75
                      ).length
                    }
                    color="#fb7185"
                  />
                </div>

                {isTeacher && (
                  <div className="forge-card">
                    <h3>My Assigned Subjects</h3>
                    {teacherSubjects.length ? (
                      <p>{teacherSubjects.join(" · ")}</p>
                    ) : (
                      <p>No subjects have been assigned to your account yet.</p>
                    )}
                  </div>
                )}

                <div className="forge-card">
                  <span className="forge-eyebrow">QUICK ACTIONS</span>
                  <h3>Workspace Shortcuts</h3>

                  <div className="forge-actions">
                    {isStaff && (
                      <button
                        className="forge-btn-primary"
                        onClick={() => setActive("attendance")}
                      >
                        Manage Attendance
                      </button>
                    )}

                    <button
                      className="forge-btn-ghost"
                      onClick={() => setActive("analytics")}
                    >
                      Open Analytics
                    </button>

                    <button
                      className="forge-btn-ghost"
                      onClick={() => setActive("timetable")}
                    >
                      View Timetable
                    </button>
                  </div>
                </div>

                <div className="forge-card">
                  <div className="forge-banner-frame forge-banner-compact">
                    <img
                      src={isStaff ? crPortalImg : adminAnalyticsImg}
                      alt="Today's Attendance Tracking & Real-Time Analytics"
                    />
                  </div>
                  <h3>Today's Live Sessions</h3>

                  {todaySessions.length === 0 ? (
                    <p>No open attendance sessions right now.</p>
                  ) : (
                    <div className="forge-table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Subject</th>
                            <th>Date</th>
                            <th>Status</th>
                          </tr>
                        </thead>

                        <tbody>
                          {todaySessions.map((s) => (
                            <tr key={s.id}>
                              <td>{s.is_custom && <span className="forge-badge">Custom Class</span>} {s.subject}{s.is_custom && <> · {formatTime(s.start_time)}–{formatTime(s.end_time)}{s.location ? ` · ${s.location}` : ""}</>}</td>
                              <td>{formatDate(s.session_date)}</td>
                              <td className="forge-ok">
                                OPEN
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="student-welcome-panel">
                  <img className="student-glass-panels" src={glassPanelsImg} alt="" />
                  <div className="student-welcome-copy"><span className="forge-eyebrow">STUDENT OVERVIEW</span><h2>Your semester, <em>in focus.</em></h2><p>Track your attendance, stay on top of classes, and keep your progress moving.</p><button type="button" className="forge-btn-primary" onClick={() => setActive("my-attendance")}>View attendance record</button></div>
                  <img src={abstractGlassBg} alt="" />
                </div>
                {profile?.student_id ? <>
                  <div className="forge-stats student-stat-grid"><Stat title="Classes Recorded" value={myClosedRecords.length} /><Stat title="Present" value={myPresent} color="#16a879" /><Stat title="Absent" value={myClosedRecords.filter((r) => r.status === "absent").length} color="#e16b78" /><Stat title="Attendance Rate" value={`${myPercentage}%`} color={myPercentage < 75 ? "#e16b78" : "#16a879"} /></div>
                  <div className="student-analytics-grid"><div className="forge-card"><StudentAttendanceChart records={myAttendance} /></div><div className="forge-card"><StudentAttendanceCalendar records={myAttendance} /></div></div>
                </> : <div className="forge-card student-link-notice"><h3>Link your student account</h3><p>Your account is not linked to the student roster yet. Please contact Admin to activate your personal attendance dashboard.</p></div>}
                <div className="forge-card">
                  <div className="forge-banner-frame forge-banner-compact">
                    <img
                      src={isStaff ? crPortalImg : adminAnalyticsImg}
                      alt="Today's Attendance Tracking & Real-Time Analytics"
                    />
                  </div>
                  <span className="forge-eyebrow">TODAY'S SCHEDULE</span>
                  <h3>Today's Live Classes</h3>

                  {todaySessions.length === 0 ? (
                    <p>
                      No attendance session is currently open.
                      Your live classes will appear here automatically.
                    </p>
                  ) : (
                    <>
                      <p>
                        Attendance is currently open for:
                      </p>

                      <div className="forge-table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Subject</th>
                              <th>Date</th>
                              <th>Status</th>
                            </tr>
                          </thead>

                          <tbody>
                            {todaySessions.map((s) => (
                              <tr key={s.id}>
                                <td>{s.is_custom && <span className="forge-badge">Custom Class</span>} {s.subject}{s.is_custom && <> · {formatTime(s.start_time)}–{formatTime(s.end_time)}{s.location ? ` · ${s.location}` : ""}</>}</td>
                                <td>{formatDate(s.session_date)}</td>
                                <td className="forge-ok">
                                  OPEN
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <button
                        type="button"
                        className="forge-btn-primary"
                        onClick={() =>
                          setActive("my-attendance")
                        }
                      >
                        Scan Class QR
                      </button>
                    </>
                  )}
                </div>

                <div className="forge-card">
                  <div className="forge-banner-frame forge-banner-compact">
                    <img
                      src={abstractGlassBg}
                      alt="My Attendance Personal Record & Semester Progress Tracker"
                    />
                  </div>
                  <h3>My Attendance</h3>

                  <p>
                    {profile?.student_id
                      ? "Your account is linked to the student roster."
                      : "Your account is not linked yet. Please contact Admin."}
                  </p>

                  <button
                    type="button"
                    className="forge-btn-primary"
                    onClick={() =>
                      setActive("my-attendance")
                    }
                  >
                    Open My Attendance
                  </button>
                </div>
              </>
            )}
          </section>
        )}

        {/* TIMETABLE */}
        {active === "timetable" && (
          <section className="forge-page">
            <div className="forge-card">
              <span className="forge-eyebrow">WEEKLY SCHEDULE</span>
              <h3>{isTeacher ? "My Assigned Timetable" : "Official Class Timetable"}</h3>

              <div className="forge-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Time</th>
                      <th>Subject</th>
                      <th>Class</th>
                      <th>Location</th>
                    </tr>
                  </thead>

                  <tbody>
                    {timetable.map((item) => (
                      <tr key={item.id}>
                        <td>{days[item.day_of_week]}</td>

                        <td>
                          {formatTime(item.start_time)} -{" "}
                          {formatTime(item.end_time)}
                        </td>

                        <td>{item.subject_code}</td>

                        <td>
                          {item.class_label || item.subject_code}
                        </td>

                        <td>
                          {item.room_name ||
                            "Location not configured"}
                        </td>
                      </tr>
                    ))}

                    {timetable.length === 0 && (
                      <tr>
                        <td colSpan="5">
                          No timetable entries found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* MY ATTENDANCE */}
        {active === "my-attendance" && (
          <section className="forge-page">
            <div className="forge-banner-frame">
              <img
                src={abstractGlassBg}
                alt="My Attendance Personal Record & Semester Progress Tracker"
              />
            </div>

            <div className="forge-card">
              <h3>My Attendance</h3>

              {!profile?.student_id ? (
                <p>
                  Your account is not linked. Please contact Admin.
                </p>
              ) : (
                <>
                  <div className="forge-stats">
                    <Stat
                      title="Closed Classes"
                      value={myClosedRecords.length}
                    />

                    <Stat
                      title="Present"
                      value={myPresent}
                      color="#10b981"
                    />

                    <Stat
                      title="Attendance"
                      value={`${myPercentage}%`}
                      color={
                        myPercentage < 75
                          ? "#fb7185"
                          : "#10b981"
                      }
                    />
                  </div>

                  {myClosedRecords.length > 0 &&
                    myPercentage < 75 && (
                      <div className="forge-alert-err">
                        Warning: Your attendance is below 75%.
                      </div>
                    )}

                  <div className="attendance-scan-intro"><img src={crPortalImg} alt="" /><div><span className="forge-eyebrow">QUICK CHECK-IN</span><p>Scan the live QR displayed by your Admin or CR during the first 20 minutes of the open class session. The QR refreshes every 15 seconds.</p></div></div>
                  <StudentQrScanner
                    onScan={submitScannedAttendanceQr}
                    disabled={studentQrBusy}
                    studentKey={profile?.student_id || session?.user?.id || "student"}
                  />
                  {studentQrBusy && <p className="forge-hint">Submitting your attendance request...</p>}
                  <p className="forge-hint">Your request goes to Admin for approval. Attendance is marked Present only after Admin approves it.</p>
                </>
              )}
            </div>

            <div className="forge-card">
              <h3>Attendance History</h3>

              <div className="forge-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Subject</th>
                      <th>Status</th>
                      <th>Session</th>
                    </tr>
                  </thead>

                  <tbody>
                    {myAttendance.map((r) => (
                      <tr key={r.id}>
                        <td>
                          {formatDate(
                            r.attendance_sessions?.session_date
                          )}
                        </td>

                        <td>
                          {r.attendance_sessions?.subject || "—"}
                        </td>

                        <td
                          className={
                            r.status === "present"
                              ? "forge-ok"
                              : "forge-bad"
                          }
                        >
                          {r.status.toUpperCase()}
                        </td>

                        <td>
                          {r.attendance_sessions?.is_open
                            ? "Open"
                            : "Closed"}
                        </td>
                      </tr>
                    ))}

                    {myAttendance.length === 0 && (
                      <tr>
                        <td colSpan="4">
                          No attendance records found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* STAFF ATTENDANCE */}
        {active === "attendance" && isStaff && (
          <section className="forge-page">
            <div className="forge-banner-frame">
              <img
                src={isStaff ? crPortalImg : adminAnalyticsImg}
                alt="Today's Attendance Tracking & Live QR Controls"
              />
            </div>

            {isAdmin && (
              <>
                <div className="forge-card">
                  <span className="forge-eyebrow">ADMIN CONTROLS</span>
                  <h3>Create Custom Class Session</h3>
                  <p>Custom sessions are clearly marked and do not change the regular timetable. Open it during the scheduled window, then close to mark remaining students absent.</p>
                  <form onSubmit={createCustomSession}>
                    <label>Subject</label>
                    <input value={customSubject} onChange={(e) => setCustomSubject(e.target.value)} placeholder="Example: AID101" maxLength={120} required />
                    <label>Date</label>
                    <input type="date" value={customDate} onChange={(e) => setCustomDate(e.target.value)} required />
                    <label>Start Time</label>
                    <input type="time" value={customStartTime} onChange={(e) => setCustomStartTime(e.target.value)} required />
                    <label>End Time</label>
                    <input type="time" value={customEndTime} onChange={(e) => setCustomEndTime(e.target.value)} required />
                    <label>Room / Location <span className="optional-label">(optional)</span></label>
                    <input value={customLocation} onChange={(e) => setCustomLocation(e.target.value)} placeholder="Example: Room 24" maxLength={160} />
                    <button className="forge-btn-primary" disabled={busy}>{busy ? "Saving..." : "Schedule Custom Session"}</button>
                  </form>
                </div>
                <div className="forge-card">
                  <h3>Manage Custom Sessions</h3>
                  <div className="forge-table-wrap">
                    <table>
                      <thead><tr><th>Subject</th><th>Date</th><th>Time</th><th>Room / Location</th><th>Status</th><th>Action</th></tr></thead>
                      <tbody>
                        {sessions.filter((s) => s.is_custom).map((s) => {
                          const localNow = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
                          const today = getIndiaDate();
                          const nowTime = `${String(localNow.getHours()).padStart(2, "0")}:${String(localNow.getMinutes()).padStart(2, "0")}`;
                          const inWindow = s.session_date === today && nowTime >= String(s.start_time || "").slice(0, 5) && nowTime < String(s.end_time || "").slice(0, 5);
                          return <tr key={s.id}><td>{s.subject} <span className="forge-badge">Custom Class</span></td><td>{formatDate(s.session_date)}</td><td>{formatTime(s.start_time)}–{formatTime(s.end_time)}</td><td>{s.location || "—"}</td><td>{s.is_open ? "Open" : "Closed"}</td><td>{!s.is_open && inWindow ? <button className="forge-btn-primary" type="button" disabled={busy} onClick={() => openCustomSession(s.id)}>Open Session</button> : !s.is_open ? "Available during scheduled time" : "Use close action below"}</td></tr>;
                        })}
                        {!sessions.some((s) => s.is_custom) && <tr><td colSpan="6">No custom sessions scheduled.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
            <div className="forge-card">
              <h3>Create Attendance Session</h3>

              <p>
                Automatic sessions are managed by the scheduler.
                Use this option only when you need a manual session.
              </p>

              <form onSubmit={createAttendanceSession}>
                <label>Subject Name / Code</label>

                <input
                  value={newSubject}
                  onChange={(e) =>
                    setNewSubject(e.target.value)
                  }
                  placeholder="Example: AID101"
                  required
                />

                <button
                  className="forge-btn-primary"
                  disabled={busy}
                >
                  {busy ? "Creating..." : "Create Session"}
                </button>
              </form>
            </div>

            <div className="forge-card">
              <h3>Attendance Records</h3>

              <label>Select Session</label>

              <select
                value={selectedSession}
                onChange={(e) =>
                  setSelectedSession(e.target.value)
                }
              >
                <option value="">Select session</option>

                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.is_custom ? "[Custom Class] " : ""}{s.subject} — {formatDate(s.session_date)}{" "}
                    {s.is_open ? "(Open)" : "(Closed)"}
                  </option>
                ))}
              </select>

              {selectedSession && (() => {
                const qrSession = sessions.find((item) => item.id === selectedSession);
                if (!qrSession?.is_open) return null;
                return (
                  <div className="forge-qr-box">
                    <h3>Live Attendance QR</h3>
                    <p>Show this QR on the classroom display. It refreshes every 15 seconds and accepts new requests only during the first 20 minutes after the session opens.</p>
                    {staffQrToken ? (
                      <div className="forge-qr-inner">
                        <QRCodeSVG value={staffQrToken} size={250} level="M" includeMargin />
                        <p><strong>{qrSession.subject}</strong> · {formatDate(qrSession.session_date)}</p>
                        <p className="forge-hint">Next QR refresh: {staffQrExpiresAt ? new Date(staffQrExpiresAt).toLocaleTimeString("en-IN") : "Refreshing"}</p>
                        <p className="forge-hint">Submission window ends: {staffQrWindowEndsAt ? new Date(staffQrWindowEndsAt).toLocaleTimeString("en-IN") : "—"}</p>
                      </div>
                    ) : <p>Generating secure QR code...</p>}
                    <button type="button" className="forge-btn-ghost" onClick={() => loadStaffQr(selectedSession)}>Refresh QR Now</button>
                  </div>
                );
              })()}

              {selectedSession && (
                <>
                  <div className="forge-stats">
                    <Stat
                      title="Present"
                      value={present}
                      color="#10b981"
                    />

                    <Stat
                      title="Absent"
                      value={absent}
                      color="#fb7185"
                    />

                    <Stat
                      title="Not Marked"
                      value={notMarked}
                    />
                  </div>

                  {sessions.find(
                    (s) => s.id === selectedSession
                  )?.is_open && (
                    <button
                      className="forge-btn-primary"
                      onClick={closeSession}
                      disabled={busy}
                    >
                      {busy
                        ? "Closing..."
                        : "Close Session & Mark Remaining Absent"}
                    </button>
                  )}

                  <div className="forge-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Student</th>
                          <th>Present</th>
                          <th>Absent</th>
                          <th>Not Marked</th>
                        </tr>
                      </thead>

                      <tbody>
                        {students.map((student) => {
                          const record = attendanceRecords.find(
                            (r) => r.student_id === student.id
                          );

                          const status =
                            record?.status || "not_marked";

                          const isOpen = sessions.find(
                            (s) => s.id === selectedSession
                          )?.is_open;

                          return (
                            <tr key={student.id}>
                              <td>{student.name}</td>

                              <td>
                                <button
                                  disabled={!isOpen}
                                  className={
                                    status === "present"
                                      ? "forge-chip-active"
                                      : "forge-chip"
                                  }
                                  onClick={() =>
                                    updateAttendance(
                                      student.id,
                                      "present"
                                    )
                                  }
                                >
                                  Present
                                </button>
                              </td>

                              <td>
                                <button
                                  disabled={!isOpen}
                                  className={
                                    status === "absent"
                                      ? "forge-chip-active"
                                      : "forge-chip"
                                  }
                                  onClick={() =>
                                    updateAttendance(
                                      student.id,
                                      "absent"
                                    )
                                  }
                                >
                                  Absent
                                </button>
                              </td>

                              <td>
                                <button
                                  disabled={!isOpen}
                                  className={
                                    status === "not_marked"
                                      ? "forge-chip-active"
                                      : "forge-chip"
                                  }
                                  onClick={() =>
                                    updateAttendance(
                                      student.id,
                                      "not_marked"
                                    )
                                  }
                                >
                                  Not Marked
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {/* STUDENTS */}
        {active === "students" && canViewData && (
          <section className="forge-page">
            {isStaff && (
              <div className="forge-card">
                <h3>Add New Student</h3>

                <form onSubmit={addStudent}>
                  <label>Student Name</label>

                  <input
                    value={newStudentName}
                    onChange={(e) =>
                      setNewStudentName(e.target.value)
                    }
                    required
                  />

                  <label>Mobile Number</label>

                  <input
                    value={newStudentPhone}
                    onChange={(e) =>
                      setNewStudentPhone(e.target.value)
                    }
                    required
                  />

                  <button
                    className="forge-btn-primary"
                    disabled={busy}
                  >
                    Add Student
                  </button>
                </form>
              </div>
            )}

            {isAdmin && (
              <>
                <div className="forge-card">
                  <h3>Link Student Account</h3>

                  <form onSubmit={linkStudent}>
                    <label>Select Student</label>

                    <select
                      value={linkStudentId}
                      onChange={(e) =>
                        setLinkStudentId(e.target.value)
                      }
                      required
                    >
                      <option value="">Choose student</option>

                      {students.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} — {s.mobile_number}
                        </option>
                      ))}
                    </select>

                    <label>Student Signup Email</label>

                    <input
                      type="email"
                      value={linkEmail}
                      onChange={(e) =>
                        setLinkEmail(e.target.value)
                      }
                      required
                    />

                    <button
                      className="forge-btn-primary"
                      disabled={busy}
                    >
                      Link Student Account
                    </button>
                  </form>
                </div>

                <div className="forge-card">
                  <h3>Link Teacher Account</h3>

                  <p>
                    Select the teacher from the official roster.
                    The signup email and registered mobile number
                    must match before Teacher access is activated.
                  </p>

                  <form onSubmit={linkTeacherAccount}>
                    <label>Select Teacher</label>

                    <select
                      value={linkTeacherId}
                      onChange={(e) =>
                        setLinkTeacherId(e.target.value)
                      }
                      required
                    >
                      <option value="">Choose teacher</option>

                      {teachers.map((teacher) => (
                        <option key={teacher.id} value={teacher.id}>
                          {teacher.name} — {teacher.mobile_number}
                        </option>
                      ))}
                    </select>

                    <label>Teacher Signup Email</label>

                    <input
                      type="email"
                      value={linkTeacherEmail}
                      onChange={(e) =>
                        setLinkTeacherEmail(e.target.value)
                      }
                      placeholder="Teacher's registered signup email"
                      required
                    />

                    <button
                      className="forge-btn-primary"
                      disabled={busy}
                    >
                      {busy ? "Linking..." : "Link Teacher Account"}
                    </button>
                  </form>
                </div>
              </>
            )}

            <div className="forge-card">
              <h3>
                {isTeacher
                  ? `Student Directory (${selectedTeacherReport.length})`
                  : `Student Directory (${students.length})`}
              </h3>

              {isTeacher && (
                <>
                  <label>Select Assigned Subject</label>

                  <select
                    value={teacherSubjectSelected}
                    onChange={(e) =>
                      changeTeacherSubject(e.target.value)
                    }
                  >
                    {teacherSubjects.map((subject) => (
                      <option key={subject} value={subject}>
                        {subject}
                      </option>
                    ))}
                  </select>

                  <p>
                    Showing the full class list for this subject.
                    Practical batches are not separated.
                  </p>
                </>
              )}

              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search students..."
              />

              <div className="forge-table-wrap">
                <table>
                  <thead>
                    {isTeacher ? (
                      <tr>
                        <th>Student Name</th>
                        <th>Attendance Percentage</th>
                      </tr>
                    ) : (
                      <tr>
                        <th>Name</th>
                        <th>Mobile Number</th>
                        <th>Present</th>
                        <th>Closed Sessions</th>
                        <th>Percentage</th>
                      </tr>
                    )}
                  </thead>

                  <tbody>
                    {isTeacher
                      ? filteredStudents.map((s) => {
                          const a = studentAnalytics.find(
                            (x) => x.id === s.id
                          );

                          return (
                            <tr key={s.id}>
                              <td>{s.name}</td>
                              <td>
                                {a && a.total > 0
                                  ? `${a.percentage}%`
                                  : "—"}
                              </td>
                            </tr>
                          );
                        })
                      : filteredStudents.map((s) => {
                          const a = studentAnalytics.find(
                            (x) => x.id === s.id
                          );

                          return (
                            <tr key={s.id}>
                              <td>{s.name}</td>
                              <td>{s.mobile_number}</td>
                              <td>{a ? a.attended : 0}</td>
                              <td>{a ? a.total : 0}</td>
                              <td>{a ? `${a.percentage}%` : "0%"}</td>
                            </tr>
                          );
                        })}

                    {filteredStudents.length === 0 && (
                      <tr>
                        <td colSpan={isTeacher ? 2 : 5}>
                          No students found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* REPORTS */}
        {active === "reports" && canViewData && (
          <section className="forge-page">
            <div className="forge-card">
              <h3>Attendance Reports</h3>

              <p>Reports include closed sessions only.</p>

              {isTeacher && (
                <>
                  <label>Select Subject</label>
                  <select
                    value={teacherSubjectSelected}
                    onChange={(e) =>
                      changeTeacherSubject(e.target.value)
                    }
                  >
                    {teacherSubjects.map((subject) => (
                      <option key={subject} value={subject}>
                        {subject}
                      </option>
                    ))}
                  </select>
                </>
              )}

              <div className="forge-stats">
                <Stat
                  title="Closed Sessions"
                  value={
                    isTeacher
                      ? Number(selectedTeacherReport[0]?.total_sessions || 0)
                      : closedSessions.length
                  }
                />

                <Stat
                  title="Students"
                  value={students.length}
                />

                <Stat
                  title="Below 75%"
                  value={
                    studentAnalytics.filter(
                      (s) =>
                        s.total > 0 && s.percentage < 75
                    ).length
                  }
                  color="#fb7185"
                />
              </div>

              <button
                className="forge-btn-primary"
                onClick={exportCSV}
                disabled={isTeacher && !teacherSubjectSelected}
              >
                Export Analytics CSV
              </button>
            </div>
          </section>
        )}

        {/* ANALYTICS */}
        {active === "analytics" && canViewData && (
          <section className="forge-page">
            <div className="forge-card">
              <h3>
                {isTeacher
                  ? "My Subject Analytics"
                  : "Class Attendance Analytics"}
              </h3>

              <p>
                Only closed sessions are included in these calculations.
              </p>

              {isTeacher && (
                <>
                  <label>Select Subject</label>
                  <select
                    value={teacherSubjectSelected}
                    onChange={(e) =>
                      changeTeacherSubject(e.target.value)
                    }
                  >
                    {teacherSubjects.map((subject) => (
                      <option key={subject} value={subject}>
                        {subject}
                      </option>
                    ))}
                  </select>
                </>
              )}

              <div className="forge-stats">
                <Stat
                  title="Total Students"
                  value={students.length}
                />

                <Stat
                  title="Closed Sessions"
                  value={
                    isTeacher
                      ? Number(selectedTeacherReport[0]?.total_sessions || 0)
                      : closedSessions.length
                  }
                />

                <Stat
                  title="Below 75%"
                  value={
                    studentAnalytics.filter(
                      (s) =>
                        s.total > 0 && s.percentage < 75
                    ).length
                  }
                  color="#fb7185"
                />

                <Stat
                  title="Eligible (75%+)"
                  value={
                    studentAnalytics.filter(
                      (s) =>
                        s.total > 0 && s.percentage >= 75
                    ).length
                  }
                  color="#10b981"
                />
              </div>
            </div>

            <div className="forge-card">
              <h3>Student-wise Attendance</h3>

              <div className="forge-table-wrap">
                <table>
                  <thead>
                    {isTeacher ? (
                      <tr>
                        <th>Student</th>
                        <th>Attendance Percentage</th>
                      </tr>
                    ) : (
                      <tr>
                        <th>Student</th>
                        <th>Present</th>
                        <th>Absent</th>
                        <th>Total Closed</th>
                        <th>Percentage</th>
                        <th>Remark</th>
                      </tr>
                    )}
                  </thead>

                  <tbody>
                    {studentAnalytics.map((s) => (
                      <tr key={s.id}>
                        <td>{s.name}</td>

                        {isTeacher ? (
                          <td>
                            {s.total > 0
                              ? `${s.percentage}%`
                              : "—"}
                          </td>
                        ) : (
                          <>
                            <td>{s.attended}</td>
                            <td>{s.missed}</td>
                            <td>{s.total}</td>

                            <td>
                              {s.total
                                ? `${s.percentage}%`
                                : "—"}
                            </td>

                            <td>
                              {s.total === 0
                                ? "No data"
                                : s.percentage < 75
                                ? "Below 75%"
                                : "Good"}
                            </td>
                          </>
                        )}
                      </tr>
                    ))}

                    {studentAnalytics.length === 0 && (
                      <tr>
                        <td colSpan={isTeacher ? 2 : 6}>
                          No attendance data available.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {!isTeacher && (
              <div className="forge-card">
                <h3>Subject-wise Attendance</h3>

                <div className="forge-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Subject</th>
                        <th>Present Marks</th>
                        <th>Possible Marks</th>
                        <th>Class Percentage</th>
                      </tr>
                    </thead>

                    <tbody>
                      {subjectAnalytics.map((s) => (
                        <tr key={s.subject}>
                          <td>{s.subject}</td>
                          <td>{s.present}</td>
                          <td>{s.possible}</td>
                          <td>{`${s.percentage}%`}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <button
                  className="forge-btn-primary"
                  onClick={exportCSV}
                >
                  Export Analytics CSV
                </button>
              </div>
            )}

            {isTeacher && (
              <div className="forge-card">
                <h3>Assigned Subject Summary</h3>

                <div className="forge-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Subject</th>
                        <th>Students</th>
                        <th>Closed Sessions</th>
                        <th>Class Attendance</th>
                      </tr>
                    </thead>

                    <tbody>
                      {subjectAnalytics.map((s) => (
                        <tr key={s.subject}>
                          <td>{s.subject}</td>
                          <td>{teacherReports[s.subject]?.length || 0}</td>
                          <td>{s.total}</td>
                          <td>{s.percentage}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        )}

        {/* ATTENDANCE VERIFICATION REQUESTS */}
        {active === "attendance-requests" && isAdmin && (
          <section className="forge-page">
            <div className="forge-card">
              <h3>Attendance Verification Requests</h3>
              <p>
                Review student QR attendance requests. CR accounts can generate QR codes but cannot view or review requests.
                Approve only after checking their presence. Every decision needs
                a review note and is recorded for audit.
              </p>
              <div className="forge-actions">
                <button
                  type="button"
                  className="forge-btn-ghost"
                  onClick={loadAttendanceVerificationRequests}
                  disabled={busy}
                >
                  Refresh Requests
                </button>
              </div>
              <div className="forge-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Subject</th>
                      <th>Date</th>
                      <th>Reason</th>
                      <th>Status</th>
                      <th>Submitted</th>
                      <th>Review Note</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {verificationRequests.map((item) => (
                      <tr key={item.request_id}>
                        <td>
                          <strong>{item.student_name || "Student"}</strong>
                          <br />
                          {item.student_mobile || "—"}
                        </td>
                        <td>{item.subject || "—"}</td>
                        <td>{formatDate(item.session_date)}</td>
                        <td>{item.reason}</td>
                        <td>
                          <span
                            className={
                              item.status === "approved"
                                ? "forge-ok"
                                : item.status === "rejected"
                                ? "forge-bad"
                                : "forge-warn"
                            }
                          >
                            {item.status?.toUpperCase()}
                          </span>
                        </td>
                        <td>
                          {item.created_at
                            ? new Date(item.created_at).toLocaleString("en-IN")
                            : "—"}
                        </td>
                        <td>{item.reviewer_note || "—"}</td>
                        <td>
                          {item.status === "pending" ? (
                            <div className="forge-actions">
                              <button
                                type="button"
                                className="forge-btn-ghost"
                                disabled={busy}
                                onClick={() =>
                                  reviewAttendanceVerification(item.request_id, "approve")
                                }
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                className="forge-btn-ghost"
                                disabled={busy}
                                onClick={() =>
                                  reviewAttendanceVerification(item.request_id, "reject")
                                }
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            "Reviewed"
                          )}
                        </td>
                      </tr>
                    ))}
                    {!verificationRequests.length && (
                      <tr>
                        <td colSpan="8">
                          No attendance verification requests found. Use Refresh Requests to check again.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* DEVICE REQUESTS */}
        {active === "devices" && isAdmin && (
          <section className="forge-page">
            <div className="forge-card">
              <h3>Registered Device Requests</h3>
              <p>
                Approve one registered device per student or teacher. Approving
                a new device replaces the previously approved device.
              </p>
              <div className="forge-actions">
                <button className="forge-btn-ghost" onClick={loadDeviceRequests}>Refresh Requests</button>
              </div>
              <div className="forge-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Role</th>
                      <th>Device</th>
                      <th>Status</th>
                      <th>Requested</th>
                      <th>Last Seen</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deviceRequests.map((item) => (
                      <tr key={item.device_id}>
                        <td>{item.user_email || item.user_id}</td>
                        <td>{item.user_role}</td>
                        <td>{item.device_name}</td>
                        <td>{item.device_status}</td>
                        <td>
                          {item.requested_at
                            ? new Date(item.requested_at).toLocaleString("en-IN")
                            : "—"}
                        </td>
                        <td>
                          {item.last_seen_at
                            ? new Date(item.last_seen_at).toLocaleString("en-IN")
                            : "—"}
                        </td>
                        <td>
                          {item.device_status === "pending" ? (
                            <div className="forge-actions">
                              <button
                                className="forge-btn-ghost"
                                disabled={busy}
                                onClick={() =>
                                  reviewDevice(item.device_id, "approve")
                                }
                              >
                                Approve
                              </button>
                              <button
                                className="forge-btn-ghost"
                                disabled={busy}
                                onClick={() =>
                                  reviewDevice(item.device_id, "reject")
                                }
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))}
                    {!deviceRequests.length && (
                      <tr>
                        <td colSpan="7">No device requests found.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* SETTINGS */}
        {active === "settings" && (
          <section className="forge-page">
            <div className="forge-card">
              <h3>Account Settings</h3>

              <p>
                <strong>Role:</strong> {role.toUpperCase()}
              </p>

              {!isTeacher && (
                <p>
                  <strong>Student Account:</strong>{" "}
                  {profile?.student_id ? "Linked" : "Not linked"}
                </p>
              )}

              {isTeacher && (
                <>
                  <p>
                    <strong>Teacher Account:</strong>{" "}
                    {profile?.teacher_id ? "Linked" : "Not linked"}
                  </p>

                  <p>
                    <strong>Assigned Subjects:</strong>{" "}
                    {teacherSubjects.length
                      ? teacherSubjects.join(", ")
                      : "No subjects assigned"}
                  </p>
                </>
              )}

              <button
                className="forge-btn-primary"
                onClick={handleLogout}
              >
                Logout
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

export default App;
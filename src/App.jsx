import React, { useState, useEffect, useRef } from "react";
import { ROLES, createSeed, STORAGE_KEY } from "./data.js";
import { loadData, saveData, uid } from "./lib.js";
import {
  Icon,
  IconButton,
  Avatar,
  Button,
  Modal,
  Badge,
} from "./components.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Students from "./pages/Students.jsx";
import { Invitations, ReviewQueue } from "./pages/Collection.jsx";
import {
  Schools,
  Agents,
  Staff,
  Classes,
  Promotion,
  Sessions,
  Settings,
  Guide,
  Activity,
} from "./pages/Management.jsx";
import {
  PrintOrders,
  Designs,
  PhotoUploads,
  OrderFormsPage,
} from "./pages/Production.jsx";
import StudentPortal from "./pages/StudentPortal.jsx";
import PortalLive from "./pages/PortalLive.jsx";
import { Login, Onboard } from "./pages/Auth.jsx";
import { clearFiles } from "./files.js";
import {
  api,
  apiMode,
  auth,
  downloadFile,
  onAuthChange,
} from "./api/client.js";
import { loadWorkspace, pushChanges, onApprovalReport } from "./api/sync.js";
import { ROLE_FROM_API } from "./api/mappers.js";
import CommandPalette from "./CommandPalette.jsx";
import PhoneApp from "./PhoneApp.jsx";
import PhoneWorkspace, { PhoneHome } from "./PhoneWorkspace.jsx";
import { nativeApp } from "./native.js";

const wantsPhoneLayout = () =>
  nativeApp ||
  /^\/app\/?$/.test(window.location.pathname) ||
  window.matchMedia("(max-width: 760px)").matches;
import { pageNames, menuItems } from "./navigation.js";
/**
 * With VITE_API_URL set the app runs against the production API: people sign in,
 * see only what their role allows and every change is saved on the server.
 * Without it, the original self-contained preview (Explore Panels) still works.
 */
export default function Root() {
  const params = new URLSearchParams(window.location.search);
  const [state, setState] = useState(apiMode ? "loading" : "demo");
  const [initialData, setInitialData] = useState(null);
  const [connectionError, setConnectionError] = useState("");
  const loadVersion = useRef(0);
  const [onboard, setOnboard] = useState(params.get("onboard"));
  const invite = params.get("invite");
  const start = async () => {
    const version = ++loadVersion.current;
    setState("loading");
    setConnectionError("");
    try {
      const school = new URLSearchParams(window.location.search).get("school");
      const workspace = await loadWorkspace(school);
      if (version !== loadVersion.current) return;
      setInitialData(workspace);
      setState("ready");
    } catch (error) {
      if (version !== loadVersion.current) return;
      setInitialData(null);
      setConnectionError(error.message);
      setState(error.status === 401 ? "login" : "error");
    }
  };
  useEffect(() => {
    if (!apiMode || invite || onboard) return;
    auth
      .restore()
      .then((ok) => (ok ? start() : setState("login")))
      .catch((error) => {
        setConnectionError(error.message);
        setState("error");
      });
    return onAuthChange(() => {
      // Switching account (open account / return to super admin / sign in):
      // start on that account's own overview, not the page the last one was on.
      window.history.replaceState({}, "", auth.takeLanding() || "/");
      if (!auth.isSignedIn()) {
        loadVersion.current++;
        setInitialData(null);
        setState("login");
      } else start();
    });
  }, [onboard]);
  if (!apiMode) return wantsPhoneLayout() ? <PhoneApp /> : <App />;
  if (invite)
    return (
      <div className="student-shell">
        <header className="student-top">
          <span className="brand student-brand">
            <img src="/logo.svg" alt="ID Card Studio" />
          </span>
        </header>
        <PortalLive invite={invite} />
      </div>
    );
  if (onboard)
    return (
      <Onboard
        token={onboard}
        onDone={() => {
          window.history.replaceState({}, "", "/");
          setOnboard(null);
        }}
      />
    );
  if (state === "login") return <Login />;
  if (state === "error")
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <img src="/logo.svg" className="auth-logo" alt="ID Studio" />
          <h1>Reconnect to your workspace</h1>
          <p role="alert">
            {connectionError || "Check your internet connection and try again."}
          </p>
          <Button
            onClick={() =>
              auth
                .restore()
                .then((ok) => (ok ? start() : setState("login")))
                .catch((error) => setConnectionError(error.message))
            }
          >
            Try again
          </Button>
          <Button variant="secondary" onClick={() => auth.logout()}>
            Sign out
          </Button>
        </section>
      </main>
    );
  if (state !== "ready")
    return (
      <div className="auth-shell">
        <p className="muted">Loading your workspace…</p>
      </div>
    );
  return (
    <App
      key={initialData.me.id + (auth.impersonating()?.id || "")}
      live
      initialData={initialData}
    />
  );
}

function App({ live = false, initialData = null }) {
  const initial = new URLSearchParams(window.location.search);
  const [phoneView, setPhoneView] = useState(wantsPhoneLayout);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const resize = () => setPhoneView(wantsPhoneLayout());
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);
  const [data, setData] = useState(() => initialData || loadData()),
    [role, setRole] = useState(
      live
        ? ROLE_FROM_API(initialData.me)
        : ROLES.some((r) => r.id === initial.get("panel"))
          ? initial.get("panel")
          : "school",
    );
  const [page, setPage] = useState(
    pageNames[initial.get("page")] ? initial.get("page") : "overview",
  );
  const [schoolId, setSchoolId] = useState(
    live
      ? initialData.schools.find((s) => s.id === initial.get("school"))?.id ||
          initialData.me.schoolId ||
          initialData.schools[0]?.id ||
          ""
      : initial.get("school") || "SCH-001",
  );
  const [session, setSession] = useState(
    live ? initialData.currentSession : "2026–27",
  );
  const [syncing, setSyncing] = useState(0);
  const dataRef = useRef(data);
  const queue = useRef(Promise.resolve());
  const viewRef = useRef({ schoolId, session });
  viewRef.current = { schoolId, session };
  const [toast, setToast] = useState(null),
    [openRoles, setOpenRoles] = useState(false),
    [notifications, setNotifications] = useState(false),
    [mobileNav, setMobileNav] = useState(false),
    [searchOpen, setSearchOpen] = useState(false),
    [focus, setFocus] = useState(null),
    [reset, setReset] = useState(false);
  const notifRef = useRef(null);
  const toastTimer = useRef();
  const notify = (message, tone = "success") => {
    setToast({ message, tone });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 5000);
  };
  useEffect(() => {
    const report = (event) =>
      notify(event.detail || "The Android action could not finish.", "error");
    window.addEventListener("native-error", report);
    return () => window.removeEventListener("native-error", report);
  }, []);
  const replaceData = (next) => {
    dataRef.current = next;
    setData(next);
  };
  const reload = async () => {
    const { schoolId: sid, session: sess } = viewRef.current;
    const next = await loadWorkspace(sid, sess);
    if (sid !== viewRef.current.schoolId || sess !== viewRef.current.session)
      return;
    replaceData(next);
    // Opening another school starts on that school's own current session.
    if (live && !sess && next.currentSession) {
      skipReload.current = true;
      setSession(next.currentSession);
    }
  };
  const skipReload = useRef(false);
  const changeSchool = (id) => {
    if (!id || id === viewRef.current.schoolId) return;
    setSchoolId(id);
    if (live) setSession("");
  };
  // In live mode every change is applied optimistically, then saved through the
  // API in order and the workspace reloaded from the server.
  const update = (fn) => {
    const prev = dataRef.current;
    const next = typeof fn === "function" ? fn(prev) : { ...prev, ...fn };
    replaceData(next);
    if (!live || next === prev) return;
    setSyncing((n) => n + 1);
    const targetSchoolId = viewRef.current.schoolId;
    queue.current = queue.current
      .then(() => pushChanges(prev, next, targetSchoolId))
      .catch((e) =>
        notify(e.message || "Could not save. Please try again.", "error"),
      )
      .then(() => reload().catch(() => {}))
      .finally(() => setSyncing((n) => n - 1));
  };
  const log = (draft, text, type = "check") => ({
    ...draft,
    audit: [
      { id: uid("EV"), text, type, time: new Date().toISOString() },
      ...draft.audit,
    ],
  });
  useEffect(() => {
    if (!live) return;
    onApprovalReport((r) =>
      notify(
        `${r.approved} approved. ${r.failed.length} need attention: ${r.failed
          .slice(0, 3)
          .map((f) => `${f.name} (${f.reason})`)
          .join("; ")}`,
        "error",
      ),
    );
  }, []);
  // Student submissions arrive from a separate portal session.
  useEffect(() => {
    if (!live || !["students", "review", "invitations"].includes(page)) return;
    let refreshing = false;
    const refreshSubmissions = () => {
      if (refreshing || document.hidden || syncing > 0) return;
      refreshing = true;
      reload()
        .catch(() => {})
        .finally(() => {
          refreshing = false;
        });
    };
    window.addEventListener("focus", refreshSubmissions);
    const timer = window.setInterval(refreshSubmissions, 20_000);
    return () => {
      window.removeEventListener("focus", refreshSubmissions);
      window.clearInterval(timer);
    };
  }, [live, page, syncing]);
  // Switching school or session loads that slice of data from the server.
  const firstLoad = useRef(true);
  useEffect(() => {
    if (!live) return;
    if (firstLoad.current) {
      firstLoad.current = false;
      return;
    }
    if (skipReload.current) {
      skipReload.current = false;
      return;
    }
    reload().catch((e) => notify(e.message, "error"));
  }, [schoolId, session]);
  useEffect(() => {
    if (live) return;
    if (!saveData(data))
      notify(
        "Browser storage is full. Remove large photo files or reset the preview.",
        "error",
      );
  }, [data]);
  useEffect(() => {
    if (live) return;
    const sync = (e) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          const next = JSON.parse(e.newValue);
          if (next.version === 1) setData(next);
        } catch {}
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  useEffect(() => {
    const u = new URL(window.location.href);
    u.searchParams.set("panel", role);
    if (role !== "student") {
      u.searchParams.set("page", page);
      u.searchParams.set("school", schoolId);
      u.searchParams.delete("student");
      u.searchParams.delete("token");
    }
    window.history.replaceState({}, "", u);
  }, [role, page, schoolId]);
  useEffect(() => {
    const restorePage = () => {
      const params = new URLSearchParams(window.location.search);
      const previousPage = params.get("page");
      setPage(
        Object.hasOwn(pageNames, previousPage) ? previousPage : "overview",
      );
      setMobileNav(false);
      setFocus(null);
      const previousSchool = params.get("school");
      if (
        dataRef.current.schools.some((school) => school.id === previousSchool)
      ) {
        setSchoolId(previousSchool);
      }
    };
    window.addEventListener("popstate", restorePage);
    return () => window.removeEventListener("popstate", restorePage);
  }, []);
  // Ctrl/Cmd + K opens universal search from anywhere.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setNotifications(false);
        setSearchOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Clicking anywhere outside the notifications panel closes it.
  useEffect(() => {
    if (!notifications || phoneView) return;
    const close = (e) => {
      if (!notifRef.current?.contains(e.target)) setNotifications(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
    };
  }, [notifications, phoneView]);
  useEffect(() => {
    const listener = (e) => {
      if (e.key === "Escape") {
        setOpenRoles(false);
        setNotifications(false);
        setSearchOpen(false);
        setMobileNav(false);
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
  const availableSchools = live
    ? data.schools
    : role === "premium"
      ? data.schools.filter((s) => s.agent === "AG-001")
      : role === "regular"
        ? data.schools.filter((s) => s.agent === "AG-002")
        : data.schools;
  const school = availableSchools.find((s) => s.id === schoolId) ||
    availableSchools[0] ||
    data.schools[0] || { id: "", name: "No school yet", short: "—" };
  const go = (target, record = null) => {
    if (target !== page) {
      const url = new URL(window.location.href);
      url.searchParams.set("page", target);
      url.searchParams.set("school", viewRef.current.schoolId);
      window.history.pushState({}, "", url);
    }
    setPage(target);
    if (record && target === "review")
      setFocus({ type: "student", id: record });
    setMobileNav(false);
    setOpenRoles(false);
    setNotifications(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const switchRole = (id) => {
    setRole(id);
    setPage("overview");
    setOpenRoles(false);
    setMobileNav(false);
    setSchoolId(id === "regular" ? "SCH-003" : "SCH-001");
    if (id === "student") {
      const u = new URL(window.location.href);
      u.searchParams.set("student", "ST-0019");
      u.searchParams.set("token", "demo-ST-0019");
      window.history.replaceState({}, "", u);
    }
  };
  const liveAgent = live && data.agents.find((a) => a.id === data.me.agentId);
  const userProfile = live
    ? { name: data.me.name, email: data.me.email, phone: "" }
    : data.profiles?.[role] ||
      (role === "school"
        ? data.profile
        : role === "super"
          ? {
              name: "Platform Admin",
              email: "admin@idstudio.example",
              phone: "9876500999",
            }
          : data.agents.find(
              (a) => a.id === (role === "regular" ? "AG-002" : "AG-001"),
            ) || data.profile);
  const ctx = {
    data,
    update,
    live,
    phoneView,
    sessions: data.sessions,
    api,
    reload,
    permissions: data.permissions || {},
    download: (path, name) =>
      downloadFile(path, name).catch((e) => notify(e.message, "error")),
    role,
    school,
    schoolId: school.id,
    availableSchools,
    session,
    setSession,
    go,
    notify,
    log,
    setSchoolId: changeSchool,
    // One-shot request from search/actions for a page to open something.
    focus,
    clearFocus: () => setFocus(null),
    userProfile,
    design: data.schoolDesigns?.[school.id] || data.design,
    schoolStudents: data.students.filter(
      (s) => s.school === school.id && s.session === session,
    ),
  };
  const selectedRole = ROLES.find((r) => r.id === role);
  const reviewCount = ctx.schoolStudents.filter(
    (s) => s.status === "In review",
  ).length;
  const unread = data.notifications.filter((n) => !n.read).length;
  // The school's current session (what everyone works in by default).
  const currentName =
    data.sessions.find((s) => s.active)?.name ||
    data.schoolCurrentSession ||
    "";
  const roleControl = (
    <div className="role-switcher">
      <button
        className="role-trigger"
        onClick={() => setOpenRoles(!openRoles)}
        aria-expanded={openRoles}
        aria-haspopup="menu"
      >
        <span className="role-icon">
          <Icon name={selectedRole.icon} size={17} />
        </span>
        <span>
          <small>EXPLORE PANELS</small>
          <strong>{selectedRole.name}</strong>
        </span>
        <Icon name="down" size={15} />
      </button>
      {openRoles && (
        <>
          <button
            className="popover-dismiss"
            aria-label="Close panel selector"
            onClick={() => setOpenRoles(false)}
          />
          <div className="role-menu" role="menu">
            <p>One project. Every perspective.</p>
            {ROLES.map((r) => (
              <button
                role="menuitem"
                key={r.id}
                onClick={() => switchRole(r.id)}
                className={role === r.id ? "selected" : ""}
              >
                <span>
                  <Icon name={r.icon} />
                </span>
                <div>
                  <strong>{r.name}</strong>
                  <small>{r.subtitle}</small>
                </div>
                {r.id === role && <Icon name="check" size={16} />}
              </button>
            ))}
            <footer>
              <span className="demo-dot" /> Interactive frontend preview
            </footer>
          </div>
        </>
      )}
    </div>
  );
  let content;
  switch (page) {
    case "students":
      content = <Students ctx={ctx} />;
      break;
    case "invitations":
      content = <Invitations ctx={ctx} />;
      break;
    case "review":
      content = <ReviewQueue ctx={ctx} />;
      break;
    case "schools":
      content = <Schools ctx={ctx} />;
      break;
    case "agents":
      content = <Agents ctx={ctx} />;
      break;
    case "staff":
      content = <Staff ctx={ctx} />;
      break;
    case "classes":
      content = <Classes ctx={ctx} />;
      break;
    case "promotion":
      content = <Promotion ctx={ctx} />;
      break;
    case "sessions":
      content = <Sessions ctx={ctx} />;
      break;
    case "settings":
      content = <Settings ctx={ctx} onReset={() => setReset(true)} />;
      break;
    case "guide":
      content = <Guide ctx={ctx} />;
      break;
    case "activity":
      content = <Activity ctx={ctx} />;
      break;
    case "photos":
      content = <PhotoUploads ctx={ctx} />;
      break;
    case "designs":
      content = <Designs ctx={ctx} />;
      break;
    case "printing":
      content = <PrintOrders ctx={ctx} />;
      break;
    case "orders":
      content = <OrderFormsPage ctx={ctx} />;
      break;
    default:
      content = phoneView ? <PhoneHome ctx={ctx} /> : <Dashboard ctx={ctx} />;
  }
  const shortcut = /Mac|iPhone|iPad/.test(
    navigator.platform || navigator.userAgent,
  )
    ? "⌘"
    : "Ctrl";
  // Pages and quick actions offered by universal search for this panel.
  const palettePages = [
    ...(menuItems[role] || menuItems.school).flatMap(([, ...items]) => items),
    ["settings", "settings"],
    ["guide", "help"],
  ].map(([key, icon]) => [key, pageNames[key], icon]);
  const act = (title, icon, target, name, keywords) => ({
    title,
    icon,
    keywords,
    run: (x) => x.go(target, name),
  });
  const paletteActions =
    {
      school: [
        act(
          "Add a student",
          "plus",
          "students",
          "addStudent",
          "new student create",
        ),
        act(
          "Import students from Excel",
          "upload",
          "students",
          "import",
          "upload sheet csv",
        ),
        act("Send student links", "email", "invitations", null, "invite email"),
        act("Review submissions", "review", "review", null, "approve"),
        act(
          "Create a print batch",
          "print",
          "printing",
          "createBatch",
          "print order",
        ),
      ],
      super: [
        act(
          "Add a school",
          "plus",
          "schools",
          "addSchool",
          "new school create",
        ),
        act(
          "Add an agent",
          "briefcase",
          "agents",
          "addAgent",
          "new agent vendor",
        ),
        act(
          "Create a print batch",
          "print",
          "printing",
          "createBatch",
          "print order",
        ),
        act(
          "Start the next session",
          "calendar",
          "sessions",
          "nextSession",
          "academic year new session",
        ),
      ],
      premium: [
        act(
          "Create a print batch",
          "print",
          "printing",
          "createBatch",
          "print order",
        ),
        act(
          "Start the next session",
          "calendar",
          "sessions",
          "nextSession",
          "academic year new session",
        ),
      ],
      regular: [
        act(
          "Create a print batch",
          "print",
          "printing",
          "createBatch",
          "print order",
        ),
        act(
          "Start the next session",
          "calendar",
          "sessions",
          "nextSession",
          "academic year new session",
        ),
      ],
    }[role] || [];
  const runPalette = (item) => {
    setSearchOpen(false);
    if (!item) return;
    item.run({
      go: (target, name) => {
        go(target);
        if (name) setFocus({ type: "action", name });
      },
      openStudent: (st) => {
        if (st.schoolId) setSchoolId(st.schoolId);
        setSession(st.session || "");
        go("students");
        setFocus({ type: "student", id: st.id });
      },
      openSchool: (sc, target) => {
        changeSchool(sc.id);
        go(target || (role === "school" ? "overview" : "students"));
      },
    });
  };
  return (
    <div
      className={
        role === "student"
          ? "student-shell"
          : phoneView
            ? "phone-workspace"
            : "app-shell"
      }
    >
      {role === "student" ? (
        <>
          <header className="student-top">
            <a href="/?panel=school" className="brand student-brand">
              <img src="/logo.svg" alt="ID Studio" />
            </a>
            {roleControl}
            <span className="preview-pill">
              <span /> Preview workspace
            </span>
          </header>
          <StudentPortal ctx={ctx} />
        </>
      ) : phoneView ? (
        <PhoneWorkspace
          ctx={ctx}
          page={page}
          pageNames={pageNames}
          groups={menuItems[role] || menuItems.school}
          selectedRole={selectedRole}
          onRoles={() => setOpenRoles(true)}
          onSearch={() => setSearchOpen(true)}
          onNotifications={() => setNotifications(true)}
          onSwitchAccount={() => setOpenRoles(true)}
          onLogout={() => {
            if (syncing)
              return notify(
                "Please wait until your changes finish saving.",
                "error",
              );
            auth.logout().catch((error) => notify(error.message, "error"));
          }}
          hasUnread={unread > 0}
          reviewCount={reviewCount}
        >
          {syncing > 0 && (
            <p role="status" className="phone-save-status">
              Saving changes…
            </p>
          )}
          {live && auth.impersonating() && (
            <div className="phone-account-notice" role="status">
              <span>Working as {data.me.name}</span>
              <Button
                variant="secondary"
                onClick={() => auth.stopImpersonating()}
              >
                Return to your account
              </Button>
            </div>
          )}
          {currentName &&
            session !== currentName &&
            !["sessions", "schools", "agents"].includes(page) && (
              <div className="phone-account-notice">
                <span>Viewing {session}</span>
                <Button
                  variant="secondary"
                  onClick={() => setSession(currentName)}
                >
                  Switch to {currentName}
                </Button>
              </div>
            )}
          {content}
        </PhoneWorkspace>
      ) : (
        <>
          {live && syncing > 0 && <div className="sync-indicator">Saving…</div>}
          {mobileNav && (
            <button
              className="nav-scrim"
              aria-label="Close navigation"
              onClick={() => setMobileNav(false)}
            />
          )}
          <aside className={`sidebar ${mobileNav ? "mobile-open" : ""}`}>
            <a
              className="brand"
              href="/?panel=school"
              aria-label="ID Studio home"
            >
              <img src="/logo.svg" alt="ID Studio" />
              <span className="brand-tag">SCHOOL IDENTITY, SIMPLIFIED.</span>
            </a>
            <div className="sidebar-workspace">
              <span className="workspace-icon">
                <Icon name="school" size={19} />
              </span>
              <div>
                <strong>
                  {role === "school" ? "School workspace" : "Partner workspace"}
                </strong>
                <small>
                  {role === "super"
                    ? "Platform administration"
                    : role === "school"
                      ? school.name
                      : live
                        ? liveAgent?.company || liveAgent?.name || data.me.name
                        : role === "regular"
                          ? "Papertrail Studio"
                          : "Northstar Print Co."}
                </small>
              </div>
            </div>
            <nav aria-label="Main navigation">
              {(menuItems[role] || menuItems.school).map(
                ([group, ...items]) => (
                  <div className="nav-group" key={group}>
                    <p>{group}</p>
                    {items.map(([key, icon]) => (
                      <button
                        key={key}
                        className={page === key ? "active" : ""}
                        onClick={() => go(key)}
                      >
                        <Icon name={icon} size={18} />
                        <span>{pageNames[key]}</span>
                        {key === "review" && reviewCount > 0 ? (
                          <b>{reviewCount}</b>
                        ) : key === "invitations" ? (
                          <span className="nav-new">NEW</span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                ),
              )}
            </nav>
            <div className="sidebar-bottom">
              <div className="guide-tile">
                <span>
                  <Icon name="sparkles" size={18} />
                  <strong>A little guidance?</strong>
                </span>
                <p>Your first batch, made easy.</p>
                <button onClick={() => go("guide")}>
                  Open quick-start guide <Icon name="arrow" size={14} />
                </button>
              </div>
              <button
                className={`bottom-nav ${page === "settings" ? "active" : ""}`}
                onClick={() => go("settings")}
              >
                <Icon name="settings" />
                <span>Settings</span>
              </button>
              <button
                className={`bottom-nav ${page === "guide" ? "active" : ""}`}
                onClick={() => go("guide")}
              >
                <Icon name="help" />
                <span>Help & getting started</span>
              </button>
              <div className="sidebar-profile">
                <Avatar name={userProfile.name} size={34} />
                <div>
                  <strong>{userProfile.name}</strong>
                  <small>{selectedRole.name}</small>
                </div>
                <IconButton
                  icon="settings"
                  label="Profile settings"
                  onClick={() => go("settings")}
                />
              </div>
            </div>
          </aside>
          <div className="main-shell">
            {live && auth.impersonating() && (
              <div className="impersonation-bar" role="status">
                <Icon name="userCog" size={15} />
                <span>
                  You are working as <strong>{data.me.name}</strong> (
                  {selectedRole.name}). Every action is logged under your
                  account.
                </span>
                <Button
                  variant="secondary"
                  onClick={() => auth.stopImpersonating()}
                >
                  Return to your account
                </Button>
              </div>
            )}

            <header className="topbar">
              <div className="breadcrumbs">
                <IconButton
                  icon="menu"
                  label="Open navigation"
                  className="icon-btn mobile-menu"
                  onClick={() => setMobileNav(true)}
                />
                <Icon name="school" size={17} />
                <span>
                  {role === "school" ? "School workspace" : selectedRole.name}
                </span>
                <Icon name="chevron" size={13} />
                <strong>{pageNames[page]}</strong>
              </div>
              <div className="topbar-right">
                {live ? (
                  <AccountMenu
                    me={data.me}
                    roleName={selectedRole.name}
                    syncing={syncing}
                    notify={notify}
                  />
                ) : (
                  roleControl
                )}
                <span className="header-separator" />
                <button
                  className="search-trigger"
                  title={`Search (${shortcut} K)`}
                  aria-label="Search"
                  aria-keyshortcuts="Control+K Meta+K"
                  onClick={() => setSearchOpen(true)}
                >
                  <Icon name="search" size={17} />
                  <span>Search</span>
                  <kbd>{shortcut} K</kbd>
                </button>
                <div className="notifications-wrap" ref={notifRef}>
                  <button
                    className="icon-btn notification-button"
                    aria-label="Notifications"
                    onClick={() => setNotifications(!notifications)}
                  >
                    <Icon name="bell" />
                    {unread > 0 && <i />}
                  </button>
                  {notifications && (
                    <div className="notification-menu">
                      <div>
                        <strong>Notifications</strong>
                        <button
                          onClick={() =>
                            update((d) => ({
                              ...d,
                              notifications: d.notifications.map((n) => ({
                                ...n,
                                read: true,
                              })),
                            }))
                          }
                        >
                          Mark all read
                        </button>
                      </div>
                      {data.notifications.map((n) => (
                        <button
                          key={n.id}
                          onClick={() => {
                            if (!n.read)
                              update((d) => ({
                                ...d,
                                notifications: d.notifications.map((x) =>
                                  x.id === n.id ? { ...x, read: true } : x,
                                ),
                              }));
                            go(
                              n.link && pageNames[n.link]
                                ? n.link
                                : n.title.includes("PDF")
                                  ? "photos"
                                  : n.title.toLowerCase().includes("batch")
                                    ? "printing"
                                    : "review",
                            );
                            setNotifications(false);
                          }}
                        >
                          <span className={n.read ? "read" : ""} />
                          <div>
                            <strong>{n.title}</strong>
                            <small>{n.text}</small>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <Avatar name={userProfile.name} size={34} />
              </div>
            </header>
            <main>
              <div className="workspace-context">
                <div>
                  <span className="demo-dot" />
                  <span>
                    {live ? school.name.toUpperCase() : "DEMO WORKSPACE"}
                  </span>
                  <span className="context-divider">/</span>
                  <span>
                    {live
                      ? syncing
                        ? "Saving changes…"
                        : "All changes saved"
                      : "Fictional data · changes stay in this browser"}
                  </span>
                </div>
                <div>
                  <Icon name="calendar" size={14} />
                  <select
                    aria-label="Academic session"
                    value={session}
                    onChange={(e) => setSession(e.target.value)}
                  >
                    {[...data.sessions]
                      .sort((a, b) => b.name.localeCompare(a.name))
                      .map((s) => (
                        <option key={s.name} value={s.name}>
                          {s.name}
                          {s.name === currentName ? " · current" : ""}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
              {currentName &&
                session !== currentName &&
                !["sessions", "schools", "agents"].includes(page) && (
                  <div className="session-banner" role="status">
                    <Icon name="calendar" size={16} />
                    <span>
                      You are viewing <strong>{session}</strong>
                      {session > currentName ? " (upcoming)" : " (past)"}. The
                      current session is <strong>{currentName}</strong>; changes
                      here apply to {session}.
                    </span>
                    <Button
                      variant="secondary"
                      onClick={() => setSession(currentName)}
                    >
                      Switch to {currentName}
                    </Button>
                  </div>
                )}
              {content}
              <footer className="main-footer">
                <span>Powered by CTC ID SOLUTIONS. All rights reserved.</span>
                <span>A little less admin. A lot more school.</span>
                <button onClick={() => go("guide")}>
                  Need a hand? <Icon name="upRight" size={13} />
                </button>
              </footer>
            </main>
          </div>
        </>
      )}
      {phoneView && openRoles && (
        <Modal title="Your account" onClose={() => setOpenRoles(false)}>
          <div className="modal-body phone-menu">
            <div className="phone-account-summary">
              <Avatar name={userProfile.name} size={44} />
              <div>
                <strong>{userProfile.name}</strong>
                <small>{userProfile.email}</small>
                <small>{selectedRole.name}</small>
              </div>
            </div>
            <Button
              variant="secondary"
              icon="settings"
              onClick={() => go("settings")}
            >
              Account settings
            </Button>
            {auth.impersonating() && (
              <Button
                variant="secondary"
                onClick={() => auth.stopImpersonating()}
              >
                Return to your account
              </Button>
            )}
            <Button
              icon="logOut"
              disabled={syncing > 0}
              onClick={() => auth.logout()}
            >
              Sign out
            </Button>
          </div>
        </Modal>
      )}
      {phoneView && notifications && (
        <Modal title="Notifications" onClose={() => setNotifications(false)}>
          <div className="modal-body notification-list">
            {unread > 0 && (
              <Button
                variant="text"
                onClick={() =>
                  update((d) => ({
                    ...d,
                    notifications: d.notifications.map((n) => ({
                      ...n,
                      read: true,
                    })),
                  }))
                }
              >
                Mark all as read
              </Button>
            )}
            {data.notifications.length === 0 && (
              <p className="muted">No notifications yet.</p>
            )}
            {data.notifications.map((notice) => (
              <button
                key={notice.id}
                className="phone-menu-row notification-row"
                onClick={() => {
                  if (!notice.read)
                    update((d) => ({
                      ...d,
                      notifications: d.notifications.map((n) =>
                        n.id === notice.id ? { ...n, read: true } : n,
                      ),
                    }));
                  go(
                    notice.link && pageNames[notice.link]
                      ? notice.link
                      : notice.title.includes("PDF")
                        ? "photos"
                        : notice.title.toLowerCase().includes("batch")
                          ? "printing"
                          : "review",
                  );
                }}
              >
                <span
                  className="notification-indicator"
                  data-unread={!notice.read || undefined}
                  aria-label={notice.read ? "Read" : "Unread"}
                  role="img"
                />
                <span>
                  <strong>{notice.title}</strong>
                  <small>{notice.text}</small>
                </span>
                <Icon name="chevron" size={16} />
              </button>
            ))}
          </div>
        </Modal>
      )}
      {toast && (
        <div role="status" className={`toast ${toast.tone}`}>
          <Icon
            name={toast.tone === "error" ? "alert" : "checkCircle"}
            size={20}
          />
          <span>{toast.message}</span>
          <IconButton
            icon="x"
            label="Dismiss notification"
            onClick={() => setToast(null)}
          />
        </div>
      )}
      <CommandPalette
        open={searchOpen && role !== "student"}
        live={live}
        api={api}
        data={data}
        role={role}
        availableSchools={availableSchools}
        pages={palettePages}
        actions={paletteActions}
        onClose={runPalette}
      />
      {reset && (
        <Modal
          title="Reset this preview?"
          subtitle="This removes local edits, uploads, and submissions and restores the fictional sample data."
          onClose={() => setReset(false)}
        >
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setReset(false)}>
              Keep my changes
            </Button>
            <Button
              onClick={() => {
                localStorage.removeItem(STORAGE_KEY);
                clearFiles().catch(() => {});
                setData(createSeed());
                setReset(false);
                setSession("2026–27");
                notify("Preview reset to the original sample data.");
              }}
            >
              Reset preview
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function AccountMenu({ me, roleName, syncing, notify }) {
  const [open, setOpen] = useState(false),
    [picker, setPicker] = useState(false),
    [users, setUsers] = useState([]),
    [q, setQ] = useState("");
  const canOpen = me.role === "SUPER_ADMIN" && !auth.impersonating();
  useEffect(() => {
    if (picker)
      api
        .get("/users")
        .then((r) => setUsers(r.items.filter((u) => u.role !== "SUPER_ADMIN")))
        .catch((e) => notify(e.message, "error"));
  }, [picker]);
  const list = users.filter((u) =>
    `${u.name} ${u.email} ${u.schoolName || ""} ${u.agentCode || ""}`
      .toLowerCase()
      .includes(q.toLowerCase()),
  );
  return (
    <div className="role-switcher">
      <button
        className="role-trigger"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <span className="role-icon">
          <Icon name="user" size={17} />
        </span>
        <span>
          <small>{roleName.toUpperCase()}</small>
          <strong>{me.name}</strong>
        </span>
        <Icon name="down" size={15} />
      </button>
      {open && (
        <>
          <button
            className="popover-dismiss"
            aria-label="Close account menu"
            onClick={() => setOpen(false)}
          />
          <div className="role-menu" role="menu">
            <p>{me.email}</p>
            {canOpen && (
              <button
                role="menuitem"
                onClick={() => (setPicker(true), setOpen(false))}
              >
                <span>
                  <Icon name="userCog" />
                </span>
                <div>
                  <strong>Open a school or agent account</strong>
                  <small>
                    Work as them with full rights; actions stay logged to you
                  </small>
                </div>
              </button>
            )}
            <button role="menuitem" onClick={() => auth.logout()}>
              <span>
                <Icon name="logOut" />
              </span>
              <div>
                <strong>
                  {auth.impersonating() ? "Return to your account" : "Sign out"}
                </strong>
                <small>
                  {syncing ? "Saving changes…" : "All changes are saved"}
                </small>
              </div>
            </button>
          </div>
        </>
      )}
      {picker && (
        <Modal
          title="Open an account"
          subtitle="Choose a school admin or agent login."
          onClose={() => setPicker(false)}
        >
          <div className="modal-body">
            <input
              className="search-input"
              placeholder="Search by name, email, school or agent code"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoFocus
            />
            <div className="account-list">
              {list.map((u) => (
                <button
                  key={u.id}
                  className="link-row"
                  onClick={async () => {
                    try {
                      await auth.impersonate(u.id);
                    } catch (e) {
                      notify(e.message, "error");
                    }
                  }}
                >
                  <Avatar name={u.name} />
                  <span>
                    <strong>{u.name}</strong>
                    <small>
                      {u.role === "AGENT"
                        ? `Agent ${u.agentCode} · ${u.agentTier?.toLowerCase()}`
                        : u.schoolName}{" "}
                      · {u.email}
                      {u.status === "INVITED" ? " · setup pending" : ""}
                    </small>
                  </span>
                  <Icon name="external" size={16} />
                </button>
              ))}
              {!list.length && <p className="muted">No matching logins.</p>}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

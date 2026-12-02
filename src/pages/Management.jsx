import React, { useEffect, useState } from "react";
import { FIELDS, STAFF_FIELDS, LOCKED_FIELDS, personIcon } from "../data.js";
import {
  PageTitle,
  Panel,
  Button,
  Icon,
  IconButton,
  SearchBox,
  Avatar,
  Badge,
  Modal,
  Field,
  Callout,
  Empty,
  DeleteConfirm,
  DateInput,
} from "../components.jsx";
import { auth } from "../api/client.js";
import { findLibraryPhoto, LibraryPicker, PhotoCrop, photoNumber } from "./Students.jsx";
import { STATES, citiesOf } from "../india.js";
import {
  uid,
  fmtDate,
  STAFF_SERVER_FIELDS,
  STAFF_LOCKED,
  staffRequiredKeys,
  toDMY,
  nextSession,
  normaliseSession,
  sessionDates,
  exportCSV,
  download,
  csvText,
  requiredKeys,
} from "../lib.js";
/** Live mode: the logins of a school or an agent, with setup-email status and resend. */
export function Logins({ ctx, schoolId, agentId, defaultName = "", defaultEmail = "" }) {
  const [users, setUsers] = useState(null),
    [name, setName] = useState(defaultName),
    [email, setEmail] = useState(defaultEmail),
    [busy, setBusy] = useState(false);
  const load = () =>
    ctx.api
      .get(`/users?${schoolId ? `schoolId=${schoolId}` : `agentId=${agentId}`}`)
      .then((r) => setUsers(r.items))
      .catch((e) => ctx.notify(e.message, "error"));
  useEffect(() => {
    load();
  }, [schoolId, agentId]);
  const run = async (fn, ok) => {
    setBusy(true);
    try {
      await fn();
      ctx.notify(ok);
      await load();
    } catch (e) {
      ctx.notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  const mail = (u) =>
    u.status === "ACTIVE" && !u.setupEmail
      ? "Account set up"
      : u.status === "ACTIVE"
        ? "Password set"
        : !u.setupEmail
          ? "No setup email sent yet"
          : u.setupEmail.status === "SENT"
            ? `Setup email sent ${new Date(u.setupEmail.sentAt).toLocaleString("en-IN")}`
            : u.setupEmail.status === "FAILED"
              ? `Setup email failed: ${u.setupEmail.error || "unknown error"}`
              : `Setup email queued${u.setupEmail.error ? ` · retrying after: ${u.setupEmail.error}` : ""}`;
  return (
    <div className="logins">
      <h3>Logins</h3>
      {users === null && <p className="muted">Loading…</p>}
      {users?.map((u) => (
        <div className="login-row" key={u.id}>
          <div>
            <strong>{u.name}</strong>
            <small>
              {u.email} · {u.status === "INVITED" ? "Waiting for password" : u.status === "DISABLED" ? "Disabled" : "Active"}
            </small>
            <small className={u.setupEmail && u.setupEmail.status !== "SENT" && u.status !== "ACTIVE" ? "error" : ""}>{mail(u)}</small>
          </div>
          <span className="row-actions">
            {u.status === "INVITED" && (
              <Button type="button" variant="secondary" icon="send" disabled={busy} onClick={() => run(() => ctx.api.post(`/users/${u.id}/resend-invite`, {}), `Setup email queued for ${u.email}.`)}>
                Resend setup email
              </Button>
            )}
            {!auth.impersonating() && (ctx.role === "super" || (schoolId && ["premium", "regular"].includes(ctx.role))) && u.status !== "DISABLED" && (
              <Button type="button" variant="secondary" icon="userCog" onClick={() => auth.impersonate(u.id).catch((e) => ctx.notify(e.message, "error"))}>
                Open account
              </Button>
            )}
          </span>
        </div>
      ))}
      {users && (schoolId || agentId) && (
        <div className="login-add">
          {!users.length && <Callout tone="amber">{schoolId ? "This school has no admin login yet." : "This agent has no login yet."} Add one and they will get an email to set their password.</Callout>}
          <div className="form-grid">
            <Field label={schoolId ? "Admin name" : "Name"}>
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Login email">
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
          </div>
          <Button
            icon="plus"
            disabled={busy || name.trim().length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)}
            type="button"
            onClick={() => run(() => ctx.api.post("/users", schoolId ? { role: "SCHOOL_ADMIN", schoolId, name: name.trim(), email: email.trim() } : { role: "AGENT", agentId, name: name.trim(), email: email.trim() }), `Login created. A setup email was queued for ${email.trim()}.`).then(() => setEmail(""))}
          >
            {schoolId ? "Add school admin login" : "Add agent login"}
          </Button>
        </div>
      )}
    </div>
  );
}
export function SchoolForm({ ctx, value, onClose }) {
  const { data, update, notify, log } = ctx;
  const [s, setS] = useState(
    value
      ? { ...value, id: value.id || uid("SCH") }
      : {
          id: uid("SCH"),
          name: "",
          short: "",
          email: "",
          phone: "",
          principal: "",
          address: "",
          city: "",
          state: "",
          country: "India",
          pin: "",
          agent: ctx.live ? (ctx.role === "super" ? "" : ctx.data.me?.agentId || "") : ctx.role === "regular" ? "AG-002" : "AG-001",
          status: "Active",
          studentRounds: 3,
          staffRounds: 3,
          color: "#326b5b",
        },
  );
  const [error, setError] = useState("");
  const set = (k, v) => setS({ ...s, [k]: v });
  const isCopy = !value?.id && Boolean(value?.copyFrom);
  const canRounds = ctx.role === "super"; // printing rounds are set by ID Card Studio
  const cities = citiesOf(s.state);
  const [otherCity, setOtherCity] = useState(Boolean(s.city) && !cities.includes(s.city));
  const save = (e) => {
    e.preventDefault();
    if (
      !s.name.trim() ||
      !s.email ||
      !s.city ||
      !/^[6-9]\d{9}$/.test(s.phone)
    ) {
      setError(
        "Add the school name, valid email, city, and 10-digit phone number.",
      );
      return;
    }
    const saved = ctx.live && !value?.id ? { ...s, adminEmail: (s.adminEmail ?? s.email ?? "").trim(), adminName: (s.adminName ?? s.principal ?? "").trim() || s.name } : s;
    if (ctx.live && !value?.id && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(saved.adminEmail)) {
      setError("Enter the school admin's login email.");
      return;
    }
    update((d) =>
      log(
        {
          ...d,
          schools: value?.id
            ? d.schools.map((x) => (x.id === s.id ? s : x))
            : [...d.schools, saved],
        },
        `${value ? "Updated" : "Created"} school ${s.name}`,
        "school",
      ),
    );
    notify(ctx.live && !value?.id ? `School saved. A setup email is on its way to ${saved.adminEmail}.` : "School details saved.");
    onClose();
  };
  return (
    <Modal
      wide
      title={value?.id ? "Edit school" : isCopy ? `Copy ${value.copyName}` : "Add a school"}
      subtitle={
        isCopy
          ? `A new school with the same ID card fields, classes, sections and designs as ${value.copyName}. Enter the new school's own name and contact details.`
          : "Set up the school contact, assigned agent, and card collection rounds."
      }
      onClose={onClose}
    >
      <form onSubmit={save}>
        <div className="modal-body">
          <div className="form-grid">
            {[
              ["name", "School name"],
              ["principal", "Principal name"],
              ["email", "School email", "email"],
              ["phone", "Contact number", "tel"],
              ["address", "Address"],
              ["country", "Country"],
              ["pin", "PIN code"],
            ].map(([k, l, t]) => (
              <Field
                key={k}
                label={l}
                required={["name", "email", "phone", "city"].includes(k)}
              >
                <input
                  type={t || "text"}
                  required={["name", "email", "phone", "city"].includes(k)}
                  value={s[k] || ""}
                  onChange={(e) => set(k, e.target.value)}
                />
              </Field>
            ))}
            <Field label="State" required>
              <select
                required
                value={s.state || ""}
                onChange={(e) => {
                  setS({ ...s, state: e.target.value, city: "" });
                  setOtherCity(false);
                }}
              >
                <option value="">Choose a state</option>
                {STATES.map((st) => (
                  <option key={st}>{st}</option>
                ))}
                {s.state && !STATES.includes(s.state) && <option>{s.state}</option>}
              </select>
            </Field>
            <Field label="City" required hint={s.state ? undefined : "Choose the state first"}>
              {otherCity ? (
                <input required value={s.city || ""} placeholder="Type the town or city" onChange={(e) => set("city", e.target.value)} />
              ) : (
                <select
                  required
                  disabled={!s.state}
                  value={s.city || ""}
                  onChange={(e) => {
                    if (e.target.value === "__other") {
                      setOtherCity(true);
                      set("city", "");
                    } else set("city", e.target.value);
                  }}
                >
                  <option value="">{s.state ? "Choose a city" : "—"}</option>
                  {cities.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                  <option value="__other">Other (type it)</option>
                </select>
              )}
            </Field>
            <Field label="Assigned agent">
              <select
                value={s.agent}
                onChange={(e) => set("agent", e.target.value)}
              >
                {ctx.live && ctx.role === "super" && <option value="">No agent (managed by ID Studio)</option>}
                {data.agents
                  .filter(
                    (a) =>
                      ctx.role === "super" ||
                      a.id === (ctx.live ? ctx.data.me?.agentId : ctx.role === "regular" ? "AG-002" : "AG-001"),
                  )
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {a.type}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Student printing rounds" hint={canRounds ? "How many print batches of students per session" : "Set by ID Card Studio"}>
              <input
                type="number"
                min="1"
                max="10"
                disabled={!canRounds}
                value={s.studentRounds ?? 3}
                onChange={(e) => set("studentRounds", +e.target.value)}
              />
            </Field>
            <Field label="Staff printing rounds" hint={canRounds ? "How many print batches of staff per session" : "Set by ID Card Studio"}>
              <input
                type="number"
                min="1"
                max="10"
                disabled={!canRounds}
                value={s.staffRounds ?? 3}
                onChange={(e) => set("staffRounds", +e.target.value)}
              />
            </Field>
            {ctx.role !== "school" && (
              <Field label="School status" hint="Inactive schools cannot sign in.">
                <select
                  value={s.status}
                  onChange={(e) => set("status", e.target.value)}
                >
                  <option>Active</option>
                  <option>Inactive</option>
                </select>
              </Field>
            )}
          </div>
          {ctx.live && !value?.id && (
            <div className="form-grid">
              <Field label="School admin name" hint="The person who will manage this school.">
                <input value={s.adminName ?? s.principal ?? ""} onChange={(e) => set("adminName", e.target.value)} />
              </Field>
              <Field label="School admin login email" required hint="They get an email to set their password.">
                <input type="email" required value={s.adminEmail ?? s.email ?? ""} onChange={(e) => set("adminEmail", e.target.value)} />
              </Field>
            </div>
          )}
          {ctx.live && value?.id && <Logins ctx={ctx} schoolId={value.id} defaultName={value.principal} defaultEmail={value.email} />}
          {error && <p className="error">{error}</p>}
          <Callout icon="settings">
            Card fields and extra fields are managed in the school’s Settings
            panel. Students and staff have separate records; only the School
            Admin manages the school-side workflow.
          </Callout>
        </div>
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" icon="check">
            Save school
          </Button>
        </div>
      </form>
    </Modal>
  );
}
export function Schools({ ctx }) {
  const { data, availableSchools, setSchoolId, go, update, notify, log } = ctx;
  const [query, setQuery] = useState(""),
    [edit, setEdit] = useState(null),
    [detail, setDetail] = useState(null),
    [remove, setRemove] = useState(null);
  const canDelete = ctx.live && ["super", "premium", "regular"].includes(ctx.role);
  useEffect(() => {
    if (ctx.focus?.name === "addSchool") {
      setEdit({});
      ctx.clearFocus();
    }
  }, [ctx.focus]);
  const rows = availableSchools.filter((s) =>
    `${s.name} ${s.city}`.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <>
      <PageTitle
        eyebrow="YOUR SCHOOL NETWORK"
        title="Good identities start with good connections."
        description="Keep school contacts, card requirements, and collections organized."
      >
        <Button icon="plus" onClick={() => setEdit({})}>
          Add school
        </Button>
      </PageTitle>
      <Panel
        title={`${availableSchools.length} connected schools`}
        subtitle="Every school has one school-admin workspace."
      >
        <div className="table-toolbar">
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder="Search schools or cities"
          />
          <Button
            variant="text"
            icon="download"
            onClick={() => {
              download(
                "schools.csv",
                csvText(rows, [
                  { key: "name", label: "School" },
                  { key: "city", label: "City" },
                  { key: "email", label: "Email" },
                  { key: "phone", label: "Phone" },
                  { key: "status", label: "Status" },
                ]),
                "text/csv",
              );
            }}
          >
            Export schools
          </Button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>SCHOOL</th>
                <th>CONTACT</th>
                <th>AGENT</th>
                <th>STUDENTS</th>
                <th>STATUS</th>
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <td>
                    <div className="person-cell">
                      <span
                        className="school-cell-icon"
                        style={{ color: s.color }}
                      >
                        <Icon name="school" />
                      </span>
                      <div>
                        <strong>{s.name}</strong>
                        <small>
                          {[s.city, s.state].filter(Boolean).join(", ")}
                        </small>
                      </div>
                    </div>
                  </td>
                  <td>
                    {s.email}
                    <small className="block muted">+91 {s.phone}</small>
                  </td>
                  <td>
                    {data.agents.find((a) => a.id === s.agent)?.name ||
                      "Unassigned"}
                  </td>
                  <td>
                    {ctx.live ? (s.studentCount ?? 0) : data.students.filter((x) => x.school === s.id).length}
                  </td>
                  <td>
                    <Badge>{s.status}</Badge>
                  </td>
                  <td>
                    <div className="row-actions">
                      <IconButton
                        icon="eye"
                        label={"View " + s.name}
                        onClick={() => setDetail(s)}
                      />
                      <IconButton
                        icon="edit"
                        label={"Edit " + s.name}
                        onClick={() => setEdit(s)}
                      />
                      <IconButton
                        icon="copy"
                        label={"Copy settings for " + s.name}
                        onClick={() =>
                          setEdit({
                            ...s,
                            id: null,
                            name: "",
                            email: "",
                            phone: "",
                            principal: "",
                            address: "",
                            copyFrom: s.id,
                            copyName: s.name,
                          })
                        }
                      />
                      {canDelete && (
                        <IconButton
                          icon="trash"
                          label={"Delete " + s.name}
                          onClick={() => setRemove(s)}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <Empty
            title="No schools found"
            text="Try another search or add a school."
          />
        )}
      </Panel>
      <Callout icon="guide">
        Agents upload photo PDFs by school. School Admins send student links,
        manage records, and approve cards. Switch panels above to experience
        each role.
      </Callout>
      {edit && (
        <SchoolForm
          ctx={ctx}
          value={edit.name || edit.copyFrom ? edit : null}
          onClose={() => setEdit(null)}
        />
      )}
      {detail && (
        <Modal
          title={detail.name}
          subtitle={[detail.city, detail.state].filter(Boolean).join(", ")}
          onClose={() => setDetail(null)}
        >
          <div className="modal-body">
            <dl className="details-list">
              {[
                ["Principal", detail.principal],
                ["Email", detail.email],
                ["Phone", detail.phone],
                ["Address", detail.address],
                ["Agent", data.agents.find((a) => a.id === detail.agent)?.name],
                ["Student rounds", detail.studentRounds],
                ["Staff rounds", detail.staffRounds],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v || "—"}</dd>
                </div>
              ))}
            </dl>
            {ctx.live && <Logins ctx={ctx} schoolId={detail.id} defaultName={detail.principal} defaultEmail={detail.email} />}
            <div className="button-row">
              {!ctx.live && (
                <a
                  className="btn secondary"
                  href={`/?panel=school&school=${detail.id}`}
                >
                  Open School Admin <Icon name="external" size={15} />
                </a>
              )}
              <Button
                onClick={() => {
                  setSchoolId(detail.id);
                  setDetail(null);
                  go("photos");
                }}
                icon="fileUp"
              >
                Photo PDFs
              </Button>
              {canDelete && (
                <Button
                  variant="secondary"
                  className="danger"
                  icon="trash"
                  onClick={() => {
                    setRemove(detail);
                    setDetail(null);
                  }}
                >
                  Delete school
                </Button>
              )}
            </div>
          </div>
        </Modal>
      )}
      {remove && (
        <DeleteConfirm
          ctx={ctx}
          path={`/schools/${remove.id}`}
          title={`Delete ${remove.name}?`}
          subtitle={`${remove.city || ""}${remove.city ? " · " : ""}${remove.email || ""}`}
          confirmText={remove.name}
          deleteLabel="Delete school"
          doneText={`${remove.name} deleted.`}
          onClose={() => setRemove(null)}
        />
      )}
    </>
  );
}
export function Agents({ ctx }) {
  const { data, update, notify, log } = ctx;
  const [tab, setTab] = useState("All"),
    [query, setQuery] = useState(""),
    [edit, setEdit] = useState(null),
    [reset, setReset] = useState(null),
    [view, setView] = useState(null),
    [remove, setRemove] = useState(null);
  // Opens the agent's own account on their Schools page (first active login).
  const openAgent = async (a) => {
    try {
      const users = (await ctx.api.get(`/users?agentId=${a.id}`)).items.filter((u) => u.status !== "DISABLED");
      const u = users.find((x) => x.status === "ACTIVE") || users[0];
      if (!u) {
        notify(`${a.name} has no login yet. Open View to add one.`, "error");
        return;
      }
      await auth.impersonate(u.id, "/?page=schools");
    } catch (e) {
      notify(e.message, "error");
    }
  };
  useEffect(() => {
    if (ctx.focus?.name === "addAgent") {
      setEdit({ ...empty, id: uid("AG") });
      ctx.clearFocus();
    }
  }, [ctx.focus]);
  const empty = {
    id: uid("AG"),
    name: "",
    email: "",
    phone: "",
    type: "Premium",
    company: "",
    city: "",
    address: "",
    state: "Rajasthan",
    country: "India",
    pin: "",
    start: "2026-11-06",
    end: "2027-11-05",
    status: "Active",
  };
  const rows = data.agents.filter(
    (a) =>
      (tab === "All" || a.type === tab) &&
      `${a.name} ${a.company} ${a.email}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const save = (e) => {
    e.preventDefault();
    update((d) =>
      log(
        {
          ...d,
          agents: d.agents.some((a) => a.id === edit.id)
            ? d.agents.map((a) => (a.id === edit.id ? edit : a))
            : [...d.agents, edit],
        },
        `Saved ${edit.type.toLowerCase()} agent ${edit.name}`,
        "briefcase",
      ),
    );
    setEdit(null);
    notify(ctx.live ? "Agent saved." : "Agent saved in the preview.");
  };
  return (
    <>
      <PageTitle
        eyebrow="PARTNERS, WITH A PURPOSE"
        title="The people behind every school ID."
        description="Manage regular and premium agents, subscriptions, and school assignments."
      >
        <Button icon="plus" onClick={() => setEdit(empty)}>
          Add agent
        </Button>
      </PageTitle>
      <Panel>
        <div className="table-tabs">
          <div>
            {["All", "Premium", "Regular"].map((t) => (
              <button
                className={tab === t ? "active" : ""}
                key={t}
                onClick={() => setTab(t)}
              >
                {t} agents
              </button>
            ))}
          </div>
        </div>
        <div className="table-toolbar">
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder="Search agents, company or email"
          />
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>AGENT</th>
                <th>TYPE</th>
                <th>CONTACT</th>
                <th>SCHOOLS</th>
                <th>SUBSCRIPTION</th>
                <th>STATUS</th>
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td>
                    <div className="person-cell">
                      <Avatar name={a.name} />
                      <div>
                        <strong>{a.name}</strong>
                        <small>{a.company}</small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <Badge>{a.type}</Badge>
                  </td>
                  <td>
                    {a.email}
                    <small className="block muted">{a.phone}</small>
                  </td>
                  <td>
                    {ctx.live ? (
                      <button
                        type="button"
                        className="link-button"
                        title={`Open ${a.name}'s account and see their schools`}
                        onClick={() => openAgent(a)}
                      >
                        {data.schools.filter((s) => s.agent === a.id).length}{" "}
                        schools
                      </button>
                    ) : (
                      <a
                        href={`/?panel=${a.type === "Premium" ? "premium" : "regular"}&page=schools`}
                      >
                        {data.schools.filter((s) => s.agent === a.id).length}{" "}
                        schools
                      </a>
                    )}
                  </td>
                  <td>
                    {a.type === "Premium" ? (
                      <>
                        <span>{fmtDate(a.end)}</span>
                        <small className="block muted">Valid until</small>
                      </>
                    ) : (
                      "Not required"
                    )}
                  </td>
                  <td>
                    <Badge>{a.status}</Badge>
                  </td>
                  <td>
                    <div className="row-actions">
                      {ctx.live && (
                        <IconButton
                          icon="eye"
                          label={"View " + a.name}
                          onClick={() => setView(a)}
                        />
                      )}
                      <IconButton
                        icon="edit"
                        label={"Edit agent " + a.name}
                        onClick={() => setEdit({ ...a })}
                      />
                      {ctx.live ? (
                        <IconButton
                          icon="trash"
                          label={"Delete agent " + a.name}
                          onClick={() => setRemove(a)}
                        />
                      ) : (
                        <IconButton
                          icon="lock"
                          label={"Reset access for " + a.name}
                          onClick={() => setReset(a)}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <Empty title="No matching agents" />}
      </Panel>
      <div className="two-col">
        <Callout icon="briefcase">
          <strong>Premium agent:</strong> school management, school photo PDFs,
          card/lanyard designs, print batches, and an own-printing option.
        </Callout>
        <Callout icon="user">
          <strong>Regular agent:</strong> assigned school management, school
          photo PDFs, and centrally fulfilled printing. No own-printing
          controls.
        </Callout>
      </div>
      {edit && (
        <Modal
          wide
          title={
            data.agents.some((a) => a.id === edit.id)
              ? "Edit agent"
              : "Add agent"
          }
          subtitle="A clear profile and the right level of access."
          onClose={() => setEdit(null)}
        >
          <form onSubmit={save} className="agent-editor">
            <div className="modal-body form-grid">
              {[
                ["name", "Agent name"],
                ["company", "Company"],
                ["email", "Email", "email"],
                ["phone", "Phone", "tel"],
                ["address", "Address"],
                ["city", "City"],
                ["state", "State"],
                ["country", "Country"],
                ["pin", "PIN code"],
              ].map(([k, l, t]) => (
                <Field
                  key={k}
                  label={l}
                  required={["name", "email", "phone"].includes(k)}
                >
                  <input
                    type={t || "text"}
                    required={["name", "email", "phone"].includes(k)}
                    value={edit[k] || ""}
                    pattern={k === "phone" ? "[6-9][0-9]{9}" : undefined}
                    onChange={(e) => setEdit({ ...edit, [k]: e.target.value })}
                  />
                </Field>
              ))}
              <Field label="Agent type">
                <select
                  value={edit.type}
                  onChange={(e) => setEdit({ ...edit, type: e.target.value })}
                >
                  <option>Premium</option>
                  <option>Regular</option>
                </select>
              </Field>
              {edit.type === "Premium" && (
                <>
                  <Field label="Subscription starts">
                    <DateInput
                      required
                      value={edit.start}
                      onChange={(v) => setEdit({ ...edit, start: v })}
                    />
                  </Field>
                  <Field label="Subscription ends">
                    <DateInput
                      required
                      value={edit.end}
                      onChange={(v) => setEdit({ ...edit, end: v })}
                    />
                  </Field>
                </>
              )}
              <Field label="Status">
                <select
                  value={edit.status}
                  onChange={(e) => setEdit({ ...edit, status: e.target.value })}
                >
                  <option>Active</option>
                  <option>Inactive</option>
                </select>
              </Field>
            </div>
            {ctx.live && data.agents.some((a) => a.id === edit.id) && (
              <div className="padded">
                <Logins ctx={ctx} agentId={edit.id} />
              </div>
            )}
            <div className="modal-actions">
              <Button variant="secondary" onClick={() => setEdit(null)}>
                Cancel
              </Button>
              <Button type="submit">Save agent</Button>
            </div>
          </form>
        </Modal>
      )}
      {view && (
        <Modal
          title={view.name}
          subtitle={`${view.type} agent${view.company ? ` · ${view.company}` : ""}`}
          onClose={() => setView(null)}
        >
          <div className="modal-body">
            <dl className="details-list">
              {[
                ["Email", view.email],
                ["Phone", view.phone],
                ["City", view.city],
                ["Schools", data.schools.filter((s) => s.agent === view.id).map((s) => s.name).join(", ")],
                ["Subscription", view.type === "Premium" ? `Valid until ${fmtDate(view.end)}` : "Not required"],
                ["Status", view.status],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v || "—"}</dd>
                </div>
              ))}
            </dl>
            <Logins ctx={ctx} agentId={view.id} defaultName={view.name} defaultEmail={view.email} />
            <div className="button-row">
              <Button icon="school" onClick={() => openAgent(view)}>
                Open account on Schools
              </Button>
              <Button
                variant="secondary"
                className="danger"
                icon="trash"
                onClick={() => {
                  setRemove(view);
                  setView(null);
                }}
              >
                Delete agent
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {remove && (
        <DeleteConfirm
          ctx={ctx}
          path={`/agents/${remove.id}`}
          title={`Delete ${remove.name}?`}
          subtitle={`${remove.type} agent${remove.company ? ` · ${remove.company}` : ""}`}
          confirmText={remove.name}
          deleteLabel="Delete agent"
          doneText={`${remove.name} deleted. Their schools are now managed by ID Studio.`}
          onClose={() => setRemove(null)}
        />
      )}
      {reset && (
        <Modal
          title="Reset agent access"
          subtitle={reset.email}
          onClose={() => setReset(null)}
        >
          <div className="modal-body">
            <Callout icon="lock">
              In the connected product this will send a secure password-reset
              email. This preview records the request only; passwords are never
              displayed.
            </Callout>
          </div>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setReset(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                update((d) =>
                  log(
                    d,
                    `Simulated access-reset request for ${reset.email}`,
                    "lock",
                  ),
                );
                notify("Demo reset request recorded. No email was sent.");
                setReset(null);
              }}
            >
              Simulate reset request
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
export function Staff({ ctx }) {
  const { data, school, update, notify, log } = ctx;
  const [query, setQuery] = useState(""),
    [edit, setEdit] = useState(null),
    [remove, setRemove] = useState(null),
    [newRole, setNewRole] = useState(""),
    [cropFile, setCropFile] = useState(null);
  const library = data.photoLibrary.filter((photo) => photo.school === school.id);
  const selectPhoto = (src, name) => setEdit((previous) => ({ ...previous, photo: src, photoNo: photoNumber(name) }));
  const rows = data.staff.filter(
    (s) =>
      s.school === school.id &&
      `${s.name} ${s.role}`.toLowerCase().includes(query.toLowerCase()),
  );
  const staffReq = staffRequiredKeys(data, school.id);
  const staffOn = (k) => STAFF_LOCKED.includes(k) || (data.staffFieldScope?.[school.id] || STAFF_FIELDS.map((f) => f[0])).includes(k);
  const staffCustom = data.customFields.filter((f) => f.school === school.id && f.audience === "staff" && f.enabled !== false);
  const save = (e) => {
    e.preventDefault();
    if (cropFile) return;
    const missing = [
      ...STAFF_FIELDS.filter(([k]) => staffOn(k) && staffReq.includes(k) && !String(edit[k] || "").trim()).map(([, l]) => l),
      ...staffCustom.filter((f) => f.required && !String(edit.custom?.[f.id] || "").trim()).map((f) => f.name),
    ];
    if (missing.length) {
      notify(`Fill the compulsory fields: ${missing.join(", ")}.`, "error");
      return;
    }
    const rec = { ...edit, name: String(edit.name || "").trim().replace(/\s+/g, " ").toUpperCase() };
    update((d) =>
      log(
        {
          ...d,
          staff: d.staff.some((s) => s.id === rec.id)
            ? d.staff.map((s) =>
                s.id === rec.id ? { ...rec, printStatus: "In review" } : s,
              )
            : [...d.staff, rec],
        },
        `Saved staff record ${edit.name}`,
        "user",
      ),
    );
    setEdit(null);
    notify("Staff record saved.");
  };
  return (
    <>
      <PageTitle
        eyebrow="THE WHOLE SCHOOL BELONGS"
        title="A familiar face for every staff ID."
        description="Manage staff identities here. Staff records do not create a separate Teacher panel."
      >
        <Button
          icon="plus"
          onClick={() =>
            setEdit({
              id: uid("SF"),
              school: school.id,
              name: "",
              email: "",
              phone: "",
              address: "",
              role: "Office staff",
              status: "Active",
              photo: "",
              printStatus: "In review",
            })
          }
        >
          Add staff member
        </Button>
      </PageTitle>
      <Panel>
        <div className="table-toolbar">
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder="Search staff name or role"
          />
          <Button
            variant="text"
            icon="download"
            onClick={() =>
              download(
                "staff.csv",
                csvText(
                  rows,
                  ["name", "role", "email", "phone", "address", "status"].map(
                    (key) => ({ key, label: key }),
                  ),
                ),
                "text/csv",
              )
            }
          >
            Export staff
          </Button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>STAFF MEMBER</th>
                <th>ROLE</th>
                <th>CONTACT</th>
                <th>CARD STATUS</th>
                <th>RECORD STATUS</th>
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <td>
                    <div className="person-cell">
                      <Avatar name={s.name} photo={s.photo} />
                      <div>
                        <strong>{s.name}</strong>
                        {s.classNo && <small>Class {s.classNo} {s.section || ""}</small>}
                      </div>
                    </div>
                  </td>
                  <td className="upper">{s.role}</td>
                  <td>
                    <span className="upper">{s.email}</span>
                    <small className="block muted">{s.phone}</small>
                  </td>
                  <td>
                    <Badge>{s.printStatus}</Badge>
                  </td>
                  <td>
                    <Badge>{s.status}</Badge>
                  </td>
                  <td>
                    <div className="row-actions">
                      {s.printStatus === "In review" && (
                        <IconButton
                          icon="check"
                          label={"Approve staff ID " + s.name}
                          onClick={() => {
                            if (!s.photo) {
                              notify(
                                "Add a staff photo before approving.",
                                "error",
                              );
                              return;
                            }
                            update((d) => ({
                              ...d,
                              staff: d.staff.map((x) =>
                                x.id === s.id
                                  ? { ...x, printStatus: "Approved" }
                                  : x,
                              ),
                            }));
                            notify("Staff ID approved for printing.");
                          }}
                        />
                      )}
                      <IconButton
                        icon="edit"
                        label={"Edit staff " + s.name}
                        onClick={() => setEdit({ ...s })}
                      />
                      <IconButton
                        icon="trash"
                        label={"Delete staff " + s.name}
                        onClick={() => setRemove(s)}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <Empty
            title="No staff found"
            text="Add the people who make your school work."
          />
        )}
      </Panel>
      {edit && (
        <Modal
          wide
          title="Staff details"
          subtitle="School-admin managed identity record."
          onClose={() => { setEdit(null); setCropFile(null); }}
        >
          <form onSubmit={save}>
            <div className="modal-body">
              <div className="student-editor-head">
                <Avatar name={edit.name} photo={edit.photo} size={64} />
                <label className="btn secondary upload-label">
                  <Icon name="upload" size={15} />
                  <span>Upload photo</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      if (
                        f.size > 15 * 1024 * 1024 ||
                        !["image/jpeg", "image/png", "image/webp"].includes(
                          f.type,
                        )
                      ) {
                        notify(
                          "Choose a JPG, PNG, or WebP image under 15 MB.",
                          "error",
                        );
                        return;
                      }
                      setCropFile(f);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
              {library.length > 0 && <LibraryPicker photos={library} onPick={(photo) => selectPhoto(photo.src, photo.name)} />}
              {cropFile && <PhotoCrop file={cropFile} notify={notify} onCancel={() => setCropFile(null)} onCrop={(src, name) => { selectPhoto(src, name); setCropFile(null); }} />}
              <div className="form-grid">
                <Field label="Photo number" hint="Enter a photo library number, or upload a photo.">
                  <input key={edit.photoNo || ""} defaultValue={edit.photoNo || ""} className="upper" onBlur={(event) => {
                    const photo = findLibraryPhoto(library, event.target.value);
                    if (photo) selectPhoto(photo.src, photo.name);
                    event.target.value = photo ? photoNumber(photo.name) : edit.photoNo || "";
                  }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }} />
                </Field>
                {STAFF_FIELDS.filter((f) =>
                  (
                    data.staffFieldScope?.[school.id] ||
                    STAFF_FIELDS.map((f) => f[0])
                  ).includes(f[0]),
                ).map(([k, l, t]) => {
                  const required = STAFF_LOCKED.includes(k) || staffReq.includes(k);
                  return (
                  <Field key={k} label={l} required={required}>
                    {t === "date" ? (
                      <DateInput value={edit[k] || ""} max={new Date().toISOString().slice(0, 10)} onChange={(v) => setEdit({ ...edit, [k]: v })} />
                    ) : ["class", "section", "gender", "role"].includes(t) ? (
                      <select
                        required={required}
                        value={edit[k] || ""}
                        onChange={(e) =>
                          setEdit({ ...edit, [k]: e.target.value })
                        }
                      >
                        <option value="">Choose {l.toLowerCase()}</option>
                        {(t === "class"
                          ? data.classes
                          : t === "section"
                            ? data.sections
                            : t === "role"
                              ? data.staffRoles
                              : ["Male", "Female", "Other", "Prefer not to say"]
                        ).map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        required={required}
                        type={t}
                        className={["text", "email"].includes(t) ? "upper" : undefined}
                        pattern={k === "phone" ? "[6-9][0-9]{9}" : undefined}
                        value={edit[k] || ""}
                        onChange={(e) =>
                          setEdit({ ...edit, [k]: k === "name" ? e.target.value.toUpperCase() : e.target.value })
                        }
                      />
                    )}
                  </Field>
                  );
                })}
                {staffCustom.map((f) => {
                  const set = (v) => setEdit({ ...edit, custom: { ...edit.custom, [f.id]: v } });
                  return (
                    <Field key={f.id} label={f.name} required={f.required}>
                      {f.type === "select" ? (
                        <select value={edit.custom?.[f.id] || ""} onChange={(e) => set(e.target.value)}>
                          <option value="">Select {f.name.toLowerCase()}</option>
                          {(f.options || []).map((o) => (
                            <option key={o}>{o}</option>
                          ))}
                        </select>
                      ) : (
                        <input value={edit.custom?.[f.id] || ""} onChange={(e) => set(e.target.value)} />
                      )}
                    </Field>
                  );
                })}
                <Field label="Status">
                  <select
                    value={edit.status}
                    onChange={(e) =>
                      setEdit({ ...edit, status: e.target.value })
                    }
                  >
                    <option>Active</option>
                    <option>Inactive</option>
                  </select>
                </Field>
              </div>
              <div className="inline-add">
                <input
                  placeholder="Add a staff role"
                  aria-label="New staff role"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                />
                <Button
                  variant="secondary"
                  disabled={!newRole.trim()}
                  onClick={() => {
                    if (data.staffRoles.includes(newRole.trim())) return;
                    update((d) => ({
                      ...d,
                      staffRoles: [...d.staffRoles, newRole.trim()],
                    }));
                    setEdit({ ...edit, role: newRole.trim() });
                    setNewRole("");
                  }}
                >
                  Add role
                </Button>
              </div>
            </div>
            <div className="modal-actions">
              <Button variant="secondary" onClick={() => setEdit(null)}>
                Cancel
              </Button>
              <Button type="submit">Save staff member</Button>
            </div>
          </form>
        </Modal>
      )}
      {remove && (
        <Modal
          title={`Delete ${remove.name}?`}
          subtitle="This removes the local staff record."
          onClose={() => setRemove(null)}
        >
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setRemove(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                update((d) => ({
                  ...d,
                  staff: d.staff.filter((s) => s.id !== remove.id),
                }));
                setRemove(null);
                notify("Staff record removed.");
              }}
            >
              Delete staff member
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
export function Classes({ ctx }) {
  const { data, schoolStudents, update, notify, go } = ctx;
  const [newClass, setNewClass] = useState(""),
    [newSection, setNewSection] = useState("");
  const [edit, setEdit] = useState(null);
  // Live: classes change on the server (which keeps them in school order and moves
  // students on a rename), then the workspace reloads.
  const classRec = (name) => (data.classRecords || []).find((c) => c.name === name);
  const liveClass = async (fn, ok) => {
    try {
      await fn();
      await ctx.reload();
      notify(ok);
      return true;
    } catch (e) {
      notify(e.message, "error");
      return false;
    }
  };
  const add = (key, value, clear) => {
    if (!value.trim()) return;
    if (data[key].some((x) => x.toLowerCase() === value.trim().toLowerCase())) {
      notify("This already exists.", "error");
      return;
    }
    if (ctx.live && key === "classes") {
      liveClass(() => ctx.api.post(`/schools/${ctx.school.id}/classes`, { name: value.trim(), sections: data.sections.length ? data.sections : ["A"] }), `Class ${value.trim()} added in its place in the class order.`).then((ok) => ok && clear(""));
      return;
    }
    update((d) => ({ ...d, [key]: [...d[key], value.trim()] }));
    clear("");
    notify(key === "classes" ? "Class added." : "Section added.");
  };
  return (
    <>
      <PageTitle
        eyebrow="A PLACE FOR EVERY STUDENT"
        title="A little structure goes a long way."
        description="Organize classes and sections, and see where photos still need collecting."
      />
      <div className="two-col">
        <Panel title="Add a class">
          <div className="inline-add padded">
            <input
              aria-label="Class name"
              placeholder="e.g. 12"
              value={newClass}
              onChange={(e) => setNewClass(e.target.value)}
              maxLength="20"
            />
            <Button
              icon="plus"
              onClick={() => add("classes", newClass, setNewClass)}
            >
              Add class
            </Button>
          </div>
        </Panel>
        <Panel title="Available sections">
          <div className="sections-list">
            {data.sections.map((sec) => (
              <span className="section-chip" key={sec}>
                <Badge>{sec}</Badge>
                <IconButton
                  icon="x"
                  label={"Delete section " + sec}
                  onClick={() => {
                    const n = schoolStudents.filter((st) => st.section === sec).length;
                    if (n) {
                      notify(`Section ${sec} has ${n} student${n === 1 ? "" : "s"}. Move them first.`, "error");
                      return;
                    }
                    update((d) => ({ ...d, sections: d.sections.filter((x) => x !== sec) }));
                    notify(`Section ${sec} deleted.`);
                  }}
                />
              </span>
            ))}
            <input
              aria-label="Section name"
              placeholder="e.g. C"
              value={newSection}
              onChange={(e) => setNewSection(e.target.value)}
              maxLength="12"
            />
            <Button
              icon="plus"
              variant="secondary"
              onClick={() => add("sections", newSection, setNewSection)}
            >
              Add section
            </Button>
          </div>
        </Panel>
      </div>
      <div className="class-grid">
        {data.classes.map((c) => {
          const students = schoolStudents.filter((s) => s.classNo === c);
          const photos = students.filter((s) => s.photo).length;
          return (
            <Panel key={c} className="class-card">
              <div>
                <span className="class-icon">
                  <Icon name="layers" />
                </span>
                <span className="row-actions">
                  <IconButton
                    icon="edit"
                    label={"Rename class " + c}
                    onClick={() => setEdit({ from: c, name: c })}
                  />
                  <IconButton
                    icon="trash"
                    label={"Delete class " + c}
                    onClick={() => {
                      if (students.length) {
                        notify(`Class ${c} has ${students.length} students. Move or delete them first.`, "error");
                        return;
                      }
                      if (!window.confirm(`Delete class ${c}?`)) return;
                      if (ctx.live && classRec(c)) {
                        liveClass(() => ctx.api.del(`/schools/${ctx.school.id}/classes/${classRec(c).id}`), `Class ${c} deleted.`);
                        return;
                      }
                      update((d) => ({ ...d, classes: d.classes.filter((x) => x !== c) }));
                      notify(`Class ${c} deleted.`);
                    }}
                  />
                </span>
              </div>
              <h2>Class {c}</h2>
              <p>{(classRec(c)?.sections.map((x) => x.name) || data.sections).join(" · ") || "No"} sections</p>
              <div className="class-card-count">
                <strong>{students.length}</strong>
                <span>students</span>
              </div>
              <div className="progress-bar">
                <div
                  style={{
                    width:
                      (students.length ? (photos / students.length) * 100 : 0) +
                      "%",
                  }}
                />
              </div>
              <small>
                {photos} with photo · {students.length - photos} without photo
              </small>
              <Button variant="text" onClick={() => go("students")}>
                View students
                <Icon name="arrow" size={14} />
              </Button>
            </Panel>
          );
        })}
      </div>
      {edit && (
        <Modal
          title="Rename class"
          subtitle="Existing students will move to the renamed class."
          onClose={() => setEdit(null)}
        >
          <div className="modal-body">
            <Field label="Class name">
              <input
                autoFocus
                value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
              />
            </Field>
            {schoolStudents.some((s) => s.classNo === edit.from) && (
              <Callout icon="students">
                {schoolStudents.filter((s) => s.classNo === edit.from).length} students in Class {edit.from} move to the new name. Their approval stays as it is.
              </Callout>
            )}
          </div>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button
              disabled={!edit.name.trim()}
              onClick={() => {
                const name = edit.name.trim();
                if (
                  name.toLowerCase() !== edit.from.toLowerCase() &&
                  data.classes.some((c) => c.toLowerCase() === name.toLowerCase())
                ) {
                  notify("A class with that name exists.", "error");
                  return;
                }
                if (name === edit.from) {
                  setEdit(null);
                  return;
                }
                if (ctx.live && classRec(edit.from)) {
                  liveClass(() => ctx.api.patch(`/schools/${ctx.school.id}/classes/${classRec(edit.from).id}`, { name }), `Class ${edit.from} renamed to ${name}.`).then((ok) => ok && setEdit(null));
                  return;
                }
                update((d) => ({
                  ...d,
                  classes: d.classes.map((c) =>
                    c === edit.from ? edit.name : c,
                  ),
                  students: d.students.map((s) =>
                    s.classNo === edit.from ? { ...s, classNo: edit.name } : s,
                  ),
                }));
                setEdit(null);
                notify("Class renamed.");
              }}
            >
              Save class
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
export function Promotion({ ctx }) {
  const { data, schoolStudents, school, update, notify, log } = ctx;
  const canCreate = ctx.live ? ctx.permissions.createSessions : ctx.role !== "school";
  const otherSessions = data.sessions.map((s) => s.name).filter((n) => n !== ctx.session).sort();
  const suggested = otherSessions.find((n) => n > ctx.session) ||
    (canCreate ? nextSession(data.sessions.map((s) => s.name)) : otherSessions[0] || "");
  const [from, setFrom] = useState(data.classes[0]),
    [section, setSection] = useState(data.sections[0] || "A"),
    [to, setTo] = useState(data.classes[1] || data.classes[0]),
    [targetSection, setTargetSection] = useState(data.sections[0] || "A"),
    [session, setSession] = useState(suggested),
    [selected, setSelected] = useState([]),
    [busy, setBusy] = useState(false),
    [result, setResult] = useState(null),
    [confirm, setConfirm] = useState(false),
    [keepPhotos, setKeepPhotos] = useState(true);
  const targetSession = normaliseSession(session);
  const existingTarget = otherSessions.includes(targetSession);
  // Moving to the next class is the usual choice.
  const pickFrom = (c) => {
    setFrom(c);
    const i = data.classes.indexOf(c);
    if (i >= 0 && data.classes[i + 1]) setTo(data.classes[i + 1]);
  };
  const rows = schoolStudents.filter(
    (s) => s.classNo === from && s.section === section && s.active,
  );
  const picked = rows.filter((s) => selected.includes(s.id));
  const promote = async () => {
    const target = normaliseSession(session);
    if (!target) {
      notify("Write the session as a year, like 2027 or 2027–28.", "error");
      return;
    }
    if (!canCreate && !existingTarget) {
      notify("Select an existing session or ask a Super Admin or your agent to create one.", "error");
      return;
    }
    if (ctx.live) {
      setBusy(true);
      try {
        const r = await ctx.api.post("/students/promote", { ids: picked.map((s) => s.id), toSession: target, className: to, section: targetSection || null, keepPhotos });
        setConfirm(false);
        setSelected([]);
        setResult({ ...r, session: target, to, targetSection });
        await ctx.reload();
        notify(`${r.promoted} students promoted to Class ${to} for ${target}${r.skipped ? `; ${r.skipped} were already there` : ""}.`);
      } catch (e) {
        notify(e.message, "error");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (session === ctx.session) {
      notify(
        "Choose a different academic session to preserve current records.",
        "error",
      );
      return;
    }
    const valid = picked.filter(
      (s) =>
        !data.students.some(
          (x) =>
            x.school === school.id &&
            x.session === session &&
            x.admission === s.admission,
        ),
    );
    if (!valid.length) {
      notify("These students already exist in the target session.", "error");
      return;
    }
    const next = valid.map((s) => ({
      ...s,
      id: uid("ST"),
      classNo: to,
      section: targetSection,
      session,
      ...(keepPhotos ? {} : { photo: "", photoNo: "", photoSource: null, captureAt: null }),
      status: keepPhotos && s.photo ? "In review" : "Draft",
      promotedFrom: s.id,
    }));
    update((d) =>
      log(
        {
          ...d,
          students: [...d.students, ...next],
          sessions: d.sessions.some((s) => s.name === session)
            ? d.sessions
            : [
                ...d.sessions,
                {
                  name: session,
                  start: "2027-04-01",
                  end: "2028-03-31",
                  active: false,
                },
              ],
        },
        `Promoted ${next.length} students to Class ${to} (${session})`,
        "up",
      ),
    );
    setConfirm(false);
    setSelected([]);
    notify(
      `${next.length} students copied to ${session}. Switch sessions above to view them.`,
    );
  };
  return (
    <>
      <PageTitle
        eyebrow="READY FOR WHAT’S NEXT"
        title="A new year. A smooth move."
        description="Promote students into a new academic session while keeping the current year’s records."
      />
      {result && (
        <Callout icon="success" tone="green">
          <strong>
            {result.promoted} students are now in Class {result.to}
            {result.targetSection ? ` – ${result.targetSection}` : ""} for {result.session}.
          </strong>{" "}
          Their cards need a fresh approval.{" "}
          <button type="button" className="link-button" onClick={() => ctx.setSession(result.session)}>
            View {result.session}
          </button>
          {!data.sessions.find((s) => s.name === result.session)?.active && (
            <>
              {" "}·{" "}
              <button type="button" className="link-button" onClick={() => ctx.go("sessions")}>
                Make {result.session} current when you are ready
              </button>
            </>
          )}
        </Callout>
      )}
      <Panel title="Choose the move">
        <div className="promotion-form">
          <Field label="From class">
            <select
              value={from}
              onChange={(e) => {
                pickFrom(e.target.value);
                setSelected([]);
              }}
            >
              {data.classes.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="From section">
            <select
              value={section}
              onChange={(e) => {
                setSection(e.target.value);
                setSelected([]);
              }}
            >
              {data.sections.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Icon name="arrow" />
          <Field label="To class">
            <select value={to} onChange={(e) => setTo(e.target.value)}>
              {data.classes.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="To section">
            <select
              value={targetSection}
              onChange={(e) => setTargetSection(e.target.value)}
            >
              {data.sections.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field label="Into session" hint={!canCreate && !otherSessions.length ? "Ask a Super Admin or your agent to create a session." : undefined}>
            {canCreate ? (
              <>
                <input
                  aria-label="Target academic session"
                  list="promotion-sessions"
                  value={session}
                  onChange={(e) => setSession(e.target.value)}
                  onBlur={() => normaliseSession(session) && setSession(normaliseSession(session))}
                  placeholder={suggested}
                />
                <datalist id="promotion-sessions">
                  {[...new Set([...otherSessions, suggested])].map((name) => <option key={name} value={name} />)}
                </datalist>
              </>
            ) : (
              <select aria-label="Target academic session" value={session} onChange={(e) => setSession(e.target.value)}>
                <option value="">Choose a session</option>
                {otherSessions.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            )}
          </Field>
        </div>
        <label className="promotion-photo-choice"><input type="checkbox" checked={keepPhotos} onChange={(event) => setKeepPhotos(event.target.checked)} /> Use existing photos in the new session</label>
      </Panel>
      <Panel
        title="Select students"
        subtitle="New-session cards return to school review."
        action={
          <Button
            icon="up"
            disabled={!picked.length || !targetSession || targetSession === ctx.session || (!canCreate && !existingTarget)}
            onClick={() => setConfirm(true)}
          >
            Promote {picked.length} students
          </Button>
        }
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label="Select students to promote"
                    checked={
                      rows.length > 0 &&
                      rows.every((s) => selected.includes(s.id))
                    }
                    onChange={() =>
                      setSelected(
                        rows.every((s) => selected.includes(s.id))
                          ? []
                          : rows.map((s) => s.id),
                      )
                    }
                  />
                </th>
                <th>STUDENT</th>
                <th>CURRENT CLASS</th>
                <th>NEW CLASS</th>
                <th>SESSION</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={"Promote " + s.name}
                      checked={selected.includes(s.id)}
                      onChange={() =>
                        setSelected(
                          selected.includes(s.id)
                            ? selected.filter((id) => id !== s.id)
                            : [...selected, s.id],
                        )
                      }
                    />
                  </td>
                  <td>
                    <div className="person-cell">
                      <Avatar name={s.name} />
                      <div>
                        <strong>{s.name}</strong>
                        <small>{s.admission}</small>
                      </div>
                    </div>
                  </td>
                  <td>
                    {s.classNo} – {s.section}
                  </td>
                  <td>
                    {to} – {targetSection}
                  </td>
                  <td>{session}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <Empty
            title="No students in this class and section"
            text="Choose another source class."
          />
        )}
      </Panel>
      {confirm && (
        <Modal
          title={`Promote ${picked.length} students?`}
          subtitle={`Class ${from} ${section} → ${to} ${targetSection} · ${session}`}
          onClose={() => setConfirm(false)}
        >
          <div className="modal-body">
            <Callout>
              Current-session records stay available. Duplicate admissions in
              the target session will be skipped. Promoted ID cards need a fresh
              school approval.
            </Callout>
          </div>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={promote}>
              {busy ? "Promoting…" : "Confirm promotion"}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
export function Sessions({ ctx }) {
  const { data, update, notify, role, school, availableSchools } = ctx;
  const multi = role !== "school"; // super admin and agents work across schools
  const canCreate = ctx.live ? ctx.permissions.createSessions : multi;
  const [counts, setCounts] = useState({}),
    [start, setStart] = useState(null), // "next session" dialog
    [makeCurrent, setMakeCurrent] = useState(null), // session to make current
    [editDates, setEditDates] = useState(null),
    [busy, setBusy] = useState(false),
    [done, setDone] = useState(null),
    [removeSession, setRemoveSession] = useState(null);
  const sessions = [...data.sessions].sort((a, b) => b.name.localeCompare(a.name));
  const current = sessions.find((s) => s.active)?.name || "";
  const next = nextSession(sessions.map((s) => s.name));
  const loadCounts = () =>
    ctx.live &&
    ctx.api
      .get(`/schools/${school.id}/sessions`)
      .then((r) => setCounts(Object.fromEntries(r.items.map((i) => [i.name, i.students]))))
      .catch(() => {});
  useEffect(() => {
    loadCounts();
  }, [school.id, data.sessions.length]);
  useEffect(() => {
    if (ctx.focus?.name === "nextSession") {
      openStart();
      ctx.clearFocus();
    }
  }, [ctx.focus]);
  const studentsIn = (name) => (ctx.live ? counts[name] : data.students.filter((x) => x.school === school.id && x.session === name).length);
  function openStart() {
    if (!canCreate) return;
    setStart({ name: next, ...sessionDates(next), datesTouched: false, current: false, all: false });
  }
  // Viewing a session in the top bar, and keeping every page on it.
  const view = (name) => {
    if (name === ctx.session) ctx.reload?.();
    else ctx.setSession(name);
  };
  const create = async (e) => {
    e.preventDefault();
    const name = normaliseSession(start.name);
    if (!name) {
      notify("Write the session as a year, like 2027 or 2027–28.", "error");
      return;
    }
    if (!start.all && sessions.some((x) => x.name === name)) {
      notify(`${name} already exists for ${school.name}.`, "error");
      return;
    }
    setBusy(true);
    try {
      if (ctx.live) {
        const body = { name, startDate: start.start, endDate: start.end, isCurrent: start.current };
        if (start.all) {
          const r = await ctx.api.post("/schools/sessions/bulk", body);
          notify(`${name} added to ${r.created} school${r.created === 1 ? "" : "s"}${r.skipped.length ? ` (${r.skipped.length} already had it)` : ""}.`);
        } else {
          await ctx.api.post(`/schools/${school.id}/sessions`, body);
          notify(`${name} added for ${school.name}.`);
        }
        if (start.current) ctx.setSession(name);
        await ctx.reload();
      } else {
        update((d) => ({
          ...d,
          sessions: [...d.sessions.map((x) => (start.current ? { ...x, active: false } : x)), { name, start: start.start, end: start.end, active: start.current }],
        }));
        if (start.current) ctx.setSession(name);
        notify(`${name} added.`);
      }
      setDone({ name, current: start.current });
      setStart(null);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  };
  const setCurrent = async () => {
    const s = makeCurrent;
    setBusy(true);
    try {
      if (ctx.live) {
        await ctx.api.patch(`/schools/${school.id}/sessions/${s.id}`, { isCurrent: true });
      } else {
        update((d) => ({ ...d, sessions: d.sessions.map((x) => ({ ...x, active: x.name === s.name })) }));
      }
      view(s.name); // switching (or reloading) brings every page onto the new session
      notify(`${s.name} is now the current session for ${school.name}. Every page now shows ${s.name}.`);
      setMakeCurrent(null);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  };
  const saveDates = async (e) => {
    e.preventDefault();
    try {
      if (ctx.live) {
        await ctx.api.patch(`/schools/${school.id}/sessions/${editDates.id}`, { startDate: editDates.start, endDate: editDates.end });
        await ctx.reload();
      } else update((d) => ({ ...d, sessions: d.sessions.map((x) => (x.name === editDates.name ? { ...x, start: editDates.start, end: editDates.end } : x)) }));
      notify("Session dates saved.");
      setEditDates(null);
    } catch (err) {
      notify(err.message, "error");
    }
  };
  return (
    <>
      <PageTitle
        eyebrow="ONE SCHOOL YEAR AT A TIME"
        title="Keep every academic year in order."
        description={canCreate ? "Start the next year, move students up, and switch the workspace when you are ready." : "View and manage the academic sessions available to your school."}
      >
        {canCreate && <Button icon="plus" onClick={openStart}>Start {next}</Button>}
      </PageTitle>
      {multi && (
        <div className="school-context-picker">
          <span className="school-cell-icon">
            <Icon name="school" />
          </span>
          <div>
            <small>Sessions for</small>
            <select aria-label="School" value={school.id} onChange={(e) => ctx.setSchoolId(e.target.value)}>
              {availableSchools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <Badge tone="green">{current ? `Current: ${current}` : "No current session"}</Badge>
        </div>
      )}
      {done && (
        <Callout icon="success" tone="green">
          <strong>{done.name} is ready{done.current ? " and is now the current session" : ""}.</strong> Next:{" "}
          <button type="button" className="link-button" onClick={() => ctx.go("promotion")}>
            promote students into {done.name}
          </button>
          {!done.current && (
            <>
              {" "}or{" "}
              <button type="button" className="link-button" onClick={() => setMakeCurrent(data.sessions.find((x) => x.name === done.name) || { name: done.name })}>
                make it the current session
              </button>
            </>
          )}
          .
        </Callout>
      )}
      <Panel title={`${sessions.length} academic session${sessions.length === 1 ? "" : "s"}`} subtitle={`${school.name} · you are viewing ${ctx.session || "—"}`}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ACADEMIC SESSION</th>
                <th>DATES</th>
                <th>STUDENTS</th>
                <th>STATUS</th>
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => {
                const n = studentsIn(s.name);
                const future = s.name > current;
                return (
                  <tr key={s.name}>
                    <td>
                      <strong>{s.name}</strong>
                      {s.name === ctx.session && <small className="block muted">Viewing now</small>}
                    </td>
                    <td>
                      {s.start ? fmtDate(s.start) : "—"} – {s.end ? fmtDate(s.end) : "—"}
                    </td>
                    <td>{n ?? "…"}</td>
                    <td>
                      <Badge tone={s.active ? "green" : future ? "blue" : "gray"}>{s.active ? "Current" : future ? "Upcoming" : "Past"}</Badge>
                    </td>
                    <td>
                      <div className="row-actions session-actions">
                        {s.name !== ctx.session && (
                          <Button variant="text" onClick={() => view(s.name)}>
                            View
                          </Button>
                        )}
                        {!s.active && (
                          <Button variant="text" onClick={() => setMakeCurrent(s)}>
                            Make current
                          </Button>
                        )}
                        <IconButton icon="edit" label={"Edit dates of " + s.name} onClick={() => setEditDates({ ...s })} />
                        {!s.active && n === 0 && <IconButton icon="trash" label={"Delete " + s.name} onClick={() => setRemoveSession(s)} />}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!sessions.length && <Empty title="No sessions yet" text={`Start ${next} to begin.`} />}
      </Panel>
      {removeSession && (
        <Modal title={`Delete session ${removeSession.name}?`} subtitle="Only an empty session can be deleted." onClose={() => setRemoveSession(null)}>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setRemoveSession(null)}>Cancel</Button>
            <Button disabled={busy} onClick={async () => {
              setBusy(true);
              try {
                if (ctx.live) await ctx.api.del(`/schools/${school.id}/sessions/${removeSession.id}`);
                else update((d) => ({ ...d, sessions: d.sessions.filter((s) => s.name !== removeSession.name) }));
                if (ctx.session === removeSession.name) ctx.setSession(current);
                else if (ctx.live) await ctx.reload();
                setRemoveSession(null);
                notify("Session deleted.");
              } catch (error) {
                notify(error.message, "error");
              } finally {
                setBusy(false);
              }
            }}>Delete session</Button>
          </div>
        </Modal>
      )}
      <Callout icon="guide">
        <strong>How sessions work:</strong> every student record belongs to one session. The current session is what everyone works in by default: new students, imports, student links, review, dashboards and print batches. Older sessions stay available from the session menu at the top. To move into a new year, start the next session, promote students into it, then make it current.
      </Callout>
      {start && (
        <Modal title="Start a new academic session" subtitle="We filled everything in. Change anything you like." onClose={() => setStart(null)}>
          <form onSubmit={create}>
            <div className="modal-body form-grid">
              <Field label="Session" hint="Type just the year, like 2027.">
                <input
                  required
                  autoFocus
                  value={start.name}
                  onChange={(e) => {
                    const v = e.target.value;
                    const n = normaliseSession(v);
                    setStart({ ...start, name: v, ...(n && !start.datesTouched ? sessionDates(n) : {}) });
                  }}
                  onBlur={() => {
                    const n = normaliseSession(start.name);
                    if (n) setStart({ ...start, name: n });
                  }}
                />
              </Field>
              <div />
              <Field label="Starts">
                <DateInput required value={start.start} onChange={(v) => setStart({ ...start, start: v, datesTouched: true })} />
              </Field>
              <Field label="Ends">
                <DateInput required min={start.start} value={start.end} onChange={(v) => setStart({ ...start, end: v, datesTouched: true })} />
              </Field>
              <label className="check-label span-two">
                <input type="checkbox" checked={start.current} onChange={(e) => setStart({ ...start, current: e.target.checked })} />
                <span>
                  Make it the current session now
                  <small className="block muted">Leave this off to prepare the new year first and switch later. {current && `${current} stays current until you switch.`}</small>
                </span>
              </label>
              {multi && ctx.live && (
                <label className="check-label span-two">
                  <input type="checkbox" checked={start.all} onChange={(e) => setStart({ ...start, all: e.target.checked })} />
                  <span>
                    Add it to all {availableSchools.length} of my schools
                    <small className="block muted">Schools that already have it are skipped.</small>
                  </span>
                </label>
              )}
            </div>
            <div className="modal-actions">
              <Button variant="secondary" onClick={() => setStart(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Saving…" : `Start ${normaliseSession(start.name) || "session"}`}
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {makeCurrent && (
        <Modal title={`Make ${makeCurrent.name} the current session?`} subtitle={school.name} onClose={() => setMakeCurrent(null)}>
          <div className="modal-body delete-impact">
            <ul>
              <li>
                New students, imports, student links, review, dashboards and new print batches will use <strong>{makeCurrent.name}</strong>.
              </li>
              <li>The whole workspace switches to {makeCurrent.name} right away.</li>
              {current && <li>{current} records are kept and stay available from the session menu at the top.</li>}
              {studentsIn(makeCurrent.name) === 0 && (
                <li>
                  {makeCurrent.name} has no students yet.{" "}
                  <button type="button" className="link-button" onClick={() => { setMakeCurrent(null); ctx.go("promotion"); }}>
                    Promote students first
                  </button>{" "}
                  if you want this year's students to carry on.
                </li>
              )}
            </ul>
          </div>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setMakeCurrent(null)}>
              Cancel
            </Button>
            <Button disabled={busy || !makeCurrent.id && ctx.live} onClick={setCurrent}>
              {busy ? "Switching…" : `Make ${makeCurrent.name} current`}
            </Button>
          </div>
        </Modal>
      )}
      {editDates && (
        <Modal title={`Dates for ${editDates.name}`} onClose={() => setEditDates(null)}>
          <form onSubmit={saveDates}>
            <div className="modal-body form-grid">
              <Field label="Starts">
                <DateInput required value={editDates.start || ""} onChange={(v) => setEditDates({ ...editDates, start: v })} />
              </Field>
              <Field label="Ends">
                <DateInput required min={editDates.start} value={editDates.end || ""} onChange={(v) => setEditDates({ ...editDates, end: v })} />
              </Field>
            </div>
            <div className="modal-actions">
              <Button variant="secondary" onClick={() => setEditDates(null)}>
                Cancel
              </Button>
              <Button type="submit">Save dates</Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
export function Settings({ ctx, onReset }) {
  const { data, school, update, notify, role } = ctx;
  const [tab, setTab] = useState("Profile"),
    [profile, setProfile] = useState({ ...ctx.userProfile }),
    [editSchool, setEditSchool] = useState(false),
    [extra, setExtra] = useState(""),
    [password, setPassword] = useState(false),
    [fieldTarget, setFieldTarget] = useState("Student"),
    [extraType, setExtraType] = useState("text"),
    [extraOptions, setExtraOptions] = useState(""),
    [extraRequired, setExtraRequired] = useState(false);
  const keys =
    fieldTarget === "Student"
      ? data.fieldScope[school.id] || data.enabledFields
      : data.staffFieldScope?.[school.id] || STAFF_FIELDS.map((f) => f[0]);
  const tabs = (
    role === "school"
      ? ["Profile", "School details", "ID card fields", "Preview settings"]
      : ["Profile", "Preview settings"]
  ).filter((t) => !(ctx.live && t === "Preview settings"));
  return (
    <>
      <PageTitle
        eyebrow="MAKE IT YOURS"
        title="The right details, in the right place."
        description="Manage your profile, school information, and the fields students complete."
      />
      <div className="review-tabs">
        {tabs.map((t) => (
          <button
            className={tab === t ? "active" : ""}
            key={t}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Profile" && (
        <Panel
          title="Your profile"
          subtitle="Contact details for this local preview."
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              update((d) => ({
                ...d,
                profiles: { ...d.profiles, [role]: profile },
                ...(role === "school" ? { profile } : {}),
              }));
              notify("Profile saved.");
            }}
          >
            <div className="padded form-grid max-form">
              {[
                ["name", "Full name"],
                ["email", "Email address", "email"],
                ["phone", "Phone number", "tel"],
              ].map(([k, l, t]) => (
                <Field key={k} label={l}>
                  <input
                    type={t || "text"}
                    required
                    value={profile[k]}
                    onChange={(e) =>
                      setProfile({ ...profile, [k]: e.target.value })
                    }
                  />
                </Field>
              ))}
            </div>
            <div className="panel-footer">
              <Button type="submit">Save profile</Button>
              <Button
                variant="secondary"
                icon="lock"
                onClick={() => setPassword(true)}
              >
                Reset password
              </Button>
            </div>
          </form>
        </Panel>
      )}
      {tab === "School details" && (
        <Panel
          title={school.name}
          action={
            <Button
              variant="secondary"
              icon="edit"
              onClick={() => setEditSchool(true)}
            >
              Edit school
            </Button>
          }
        >
          <dl className="details-list padded">
            {[
              ["School email", school.email],
              ["Principal", school.principal],
              ["Phone", school.phone],
              ["Address", school.address],
              ["Student printing rounds", school.studentRounds],
              ["Staff printing rounds", school.staffRounds],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}
      {tab === "ID card fields" && (
        <Panel
          title="The details your school needs"
          subtitle="Changes appear in manual student editing, the personal student link, and review screens."
        >
          <div className="field-target-tabs">
            <Button
              variant={fieldTarget === "Student" ? "soft" : "secondary"}
              onClick={() => setFieldTarget("Student")}
            >
              Student card fields
            </Button>
            <Button
              variant={fieldTarget === "Staff" ? "soft" : "secondary"}
              onClick={() => setFieldTarget("Staff")}
            >
              Staff card fields
            </Button>
          </div>
          <div className="field-switches">
            {(fieldTarget === "Student" ? FIELDS : STAFF_FIELDS.filter(([k]) => !ctx.live || STAFF_SERVER_FIELDS.includes(k))).map(
              ([key, label]) => {
                const staffMode = fieldTarget === "Staff";
                const locked = staffMode ? STAFF_LOCKED.includes(key) : LOCKED_FIELDS.includes(key);
                const printed = locked || keys.includes(key);
                const reqList = staffMode ? staffRequiredKeys(data, school.id) : requiredKeys(data, school.id);
                const compulsory = locked || (printed && reqList.includes(key));
                const scopeKey = staffMode ? "staffFieldScope" : "fieldScope";
                const reqKey = staffMode ? "staffFieldRequired" : "fieldRequired";
                return (
                  <label key={key} className="field-switch-row">
                    <span>
                      <strong>{label}</strong>
                      <small>{!printed ? "Not printed or collected" : compulsory ? "Compulsory" : "Optional"}</small>
                    </span>
                    <span className="field-switch-controls">
                      <span className="switch-caption">On card</span>
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label={`Print ${label} on the card`}
                        disabled={locked}
                        checked={printed}
                        onChange={() =>
                          update((d) => ({
                            ...d,
                            [scopeKey]: { ...d[scopeKey], [school.id]: keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key] },
                          }))
                        }
                      />
                      <span className="switch-caption">Compulsory</span>
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label={`Make ${label} compulsory`}
                        disabled={locked || !printed}
                        checked={compulsory}
                        onChange={() =>
                          update((d) => {
                            const req = staffMode ? staffRequiredKeys(d, school.id) : requiredKeys(d, school.id);
                            return { ...d, [reqKey]: { ...d[reqKey], [school.id]: req.includes(key) ? req.filter((k) => k !== key) : [...req, key] } };
                          })
                        }
                      />
                    </span>
                  </label>
                );
              },
            )}
          </div>
          <div className="padded">
            <h3>Extra school fields</h3>
            <p className="muted">
              Your own {fieldTarget === "Staff" ? "staff" : "student"} fields, as free text or a dropdown with your own choices (for example House: Red, Blue, Green, Yellow).
            </p>
            {data.customFields
              .filter((f) => f.school === school.id && (fieldTarget === "Staff" ? f.audience === "staff" : f.audience !== "staff"))
              .map((f) => {
                const setF = (patch) => update((d) => ({ ...d, customFields: d.customFields.map((x) => (x.id === f.id ? { ...x, ...patch } : x)) }));
                const on = f.enabled !== false;
                return (
                  <div className="custom-field-row" key={f.id}>
                    <span>
                      <strong>{f.name}</strong>
                      <small>
                        {f.type === "select" ? `Dropdown · ${(f.options || []).join(", ") || "no choices yet"}` : "Text"} · {!on ? "Not collected" : f.required ? "Compulsory" : "Optional"}
                      </small>
                    </span>
                    <span className="field-switch-controls">
                      <span className="switch-caption">On card</span>
                      <input type="checkbox" role="switch" aria-label={`Print ${f.name} on the card`} checked={on} onChange={() => setF({ enabled: !on, required: !on ? f.required : false })} />
                      <span className="switch-caption">Compulsory</span>
                      <input type="checkbox" role="switch" aria-label={`Make ${f.name} compulsory`} disabled={!on} checked={on && Boolean(f.required)} onChange={() => setF({ required: !f.required })} />
                      <IconButton icon="trash" label={"Remove field " + f.name} onClick={() => update((d) => ({ ...d, customFields: d.customFields.filter((x) => x.id !== f.id) }))} />
                    </span>
                  </div>
                );
              })}
            <div className="custom-field-add">
              <Field label="Field name">
                <input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="e.g. House" aria-label="Extra school field" maxLength="50" />
              </Field>
              <Field label="Type">
                <select value={extraType} onChange={(e) => setExtraType(e.target.value)}>
                  <option value="text">Text</option>
                  <option value="select">Dropdown</option>
                </select>
              </Field>
              {extraType === "select" && (
                <Field label="Choices (comma separated)">
                  <input value={extraOptions} onChange={(e) => setExtraOptions(e.target.value)} placeholder="Red, Blue, Green, Yellow" />
                </Field>
              )}
              <label className="check-label">
                <input type="checkbox" checked={extraRequired} onChange={(e) => setExtraRequired(e.target.checked)} />
                <span>Compulsory</span>
              </label>
              <Button
                variant="secondary"
                icon="plus"
                disabled={!extra.trim() || (extraType === "select" && !extraOptions.split(",").some((o) => o.trim()))}
                onClick={() => {
                  if (data.customFields.some((f) => f.school === school.id && f.audience === (fieldTarget === "Staff" ? "staff" : "student") && f.name.toLowerCase() === extra.trim().toLowerCase())) {
                    notify("This extra field already exists.", "error");
                    return;
                  }
                  const options = extraType === "select" ? [...new Set(extraOptions.split(",").map((o) => o.trim()).filter(Boolean))] : [];
                  update((d) => ({
                    ...d,
                    customFields: [
                      ...d.customFields,
                      { id: uid("FIELD"), school: school.id, name: extra.trim(), audience: fieldTarget === "Staff" ? "staff" : "student", type: extraType, options, enabled: true, required: extraRequired },
                    ],
                  }));
                  setExtra("");
                  setExtraOptions("");
                  setExtraRequired(false);
                  notify(`${extraType === "select" ? "Dropdown" : "Field"} added to the ${fieldTarget === "Staff" ? "staff" : "student"} form.`);
                }}
              >
                Add field
              </Button>
            </div>
          </div>
          <div className="table-note">
            <Icon name="checkCircle" size={15} />
            Students can leave optional fields blank; compulsory fields must be
            filled before a card can be approved.
          </div>
        </Panel>
      )}
      {tab === "Preview settings" && (
        <Panel
          title="Your preview, your pace"
          subtitle="A safe space to explore the whole product."
        >
          <div className="padded">
            <Callout icon="play">
              All schools, students, contacts, emails, and print records are
              fictional. Local edits persist in this browser. No backend or
              messaging service is connected.
            </Callout>
            <div className="settings-row">
              <div>
                <h3>Start fresh</h3>
                <p>
                  Restore the original sample records and remove your local
                  changes.
                </p>
              </div>
              <Button icon="reset" variant="secondary" onClick={onReset}>
                Reset demo data
              </Button>
            </div>
          </div>
        </Panel>
      )}
      {editSchool && (
        <SchoolForm
          ctx={ctx}
          value={school}
          onClose={() => setEditSchool(false)}
        />
      )}
      {password && ctx.live && <ChangePassword ctx={ctx} onClose={() => setPassword(false)} />}
      {password && !ctx.live && (
        <Modal
          title="Reset password"
          subtitle="Account security is a backend integration step."
          onClose={() => setPassword(false)}
        >
          <div className="modal-body">
            <Callout icon="lock">
              This preview does not store passwords or authenticate users. A
              connected version will email a secure reset link to{" "}
              {profile.email}.
            </Callout>
          </div>
          <div className="modal-actions">
            <Button
              onClick={() => {
                setPassword(false);
                notify("Demo reset request recorded. No real email was sent.");
              }}
            >
              Simulate reset email
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
function ChangePassword({ ctx, onClose }) {
  const [current, setCurrent] = useState(""),
    [next, setNext] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const save = async () => {
    if (next.length < 8 || !/[a-z]/i.test(next) || !/\d/.test(next))
      return setError("Use at least 8 characters with a letter and a number.");
    setBusy(true);
    try {
      await ctx.api.post("/auth/password/change", { currentPassword: current, newPassword: next });
      ctx.notify("Password changed. Other devices have been signed out.");
      onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  return (
    <Modal title="Change password" onClose={onClose}>
      <div className="modal-body form-grid">
        {error && <Callout tone="coral">{error}</Callout>}
        <Field label="Current password" required>
          <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </Field>
        <Field label="New password" required hint="At least 8 characters with a letter and a number.">
          <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
      </div>
      <div className="modal-actions">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={busy || !current || !next} onClick={save}>
          Change password
        </Button>
      </div>
    </Modal>
  );
}
export function Guide({ ctx }) {
  const { role, go } = ctx;
  const steps =
    role === "school"
      ? [
          [
            "students",
            "students",
            "Start with your school list",
            "Import a CSV or XLSX file with names, admission numbers, and existing email contacts.",
          ],
          [
            "email",
            "invitations",
            "Send personal invitations",
            "Select students and preview their email. Each student gets their own form link.",
          ],
          [
            "face",
            "review",
            "Check details and the photo",
            "Students confirm the demo code, complete the form, capture a photo, and submit. You review everything.",
          ],
          [
            "print",
            "printing",
            "Approve and send to print",
            "Create a batch using approved student and staff records. Track printing through delivery.",
          ],
        ]
      : [
          [
            "school",
            "schools",
            "Set up your schools",
            "Keep the school office contact and assigned agent up to date.",
          ],
          [
            "fileUp",
            "photos",
            "Upload school photo PDFs",
            "Select the school and upload a photo PDF. Add pages and notes for review.",
          ],
          [
            "review",
            "review",
            "Let the school approve",
            "School Admins review student details and photos. Teacher access is removed.",
          ],
          [
            "print",
            "printing",
            "Keep production moving",
            "Create approved batches, download card proofs and CSV data, then update the delivery timeline.",
          ],
        ];
  return (
    <>
      <PageTitle
        eyebrow="A GOOD PLACE TO START"
        title="Your first school ID, made simple."
        description="A short guide to who does what, and what happens next."
      />
      <div className="guide-banner">
        <Icon name="sparkles" size={32} />
        <div>
          <h2>One connected journey. Clear responsibilities.</h2>
          <p>
            School Admin → student invitation → school review → agent / print
            team → delivery.
          </p>
        </div>
      </div>
      <div className="guide-grid">
        {steps.map(([icon, page, title, text], i) => (
          <Panel className="guide-card" key={title}>
            <div>
              <span className="guide-number">0{i + 1}</span>
              <Icon name={icon} size={24} />
            </div>
            <h2>{title}</h2>
            <p>{text}</p>
            <Button variant="text" onClick={() => go(page)}>
              Open {page === "photos" ? "photo uploads" : page}
              <Icon name="arrow" size={14} />
            </Button>
          </Panel>
        ))}
      </div>
      <Panel
        title="Every panel, explained"
        subtitle="Use the Explore Panels dropdown at the top to walk through the full product."
      >
        <div className="role-explainer">
          {[
            [
              "shield",
              "Super Admin",
              "Manage agents and their subscription tiers, schools, academic sessions, designs, photo uploads, approval oversight, and production.",
            ],
            [
              "briefcase",
              "Premium Agent",
              "Manage assigned schools, upload school-wise photo PDFs, choose designs, and manage print batches with an own-printing option.",
            ],
            [
              "user",
              "Regular Agent",
              "Manage assigned schools, upload school-wise photo PDFs, and follow centrally fulfilled print orders.",
            ],
            [
              "school",
              "School Admin",
              "Manage students and staff, email invitations, manual corrections, classes, promotion, photo review, designs, and print submission.",
            ],
            [
              "graduation",
              "Student invitation",
              "Open a personal demo link, enter the sample verification code, complete ID fields, capture a photo, and submit for school approval.",
            ],
          ].map(([icon, name, text]) => (
            <div key={name}>
              <span>
                <Icon name={icon} />
              </span>
              <div>
                <h3>{name}</h3>
                <p>{text}</p>
              </div>
            </div>
          ))}
        </div>
      </Panel>
      <Callout icon="help">
        <strong>What changed:</strong> No separate Teacher panel or
        teacher-approval step. Teachers can still have staff ID records. Email
        links replace teacher-led student collection; WhatsApp is marked for the
        next phase. For this frontend preview, delivery, authentication, and
        identity verification are simulated.
      </Callout>
    </>
  );
}
export function Activity({ ctx }) {
  const { data, live, role } = ctx;
  const [filters, setFilters] = useState({ userId: "", schoolId: "", from: "", to: "" });
  const [rows, setRows] = useState(null),
    [cursor, setCursor] = useState(null),
    [users, setUsers] = useState([]),
    [error, setError] = useState("");
  const query = (c) =>
    new URLSearchParams(
      Object.entries({ ...filters, size: 50, cursor: c || "" }).filter(([, v]) => v),
    ).toString();
  const load = async (more = false) => {
    setError("");
    try {
      const r = await ctx.api.get(`/activity?${query(more ? cursor : "")}`);
      setRows((prev) => (more ? [...(prev || []), ...r.items] : r.items));
      setCursor(r.nextCursor);
    } catch (e) {
      setError(e.message);
    }
  };
  useEffect(() => {
    if (live) load();
  }, [live, filters]);
  useEffect(() => {
    if (live && role !== "regular" && role !== "premium")
      ctx.api.get("/users").then((r) => setUsers(r.items)).catch(() => {});
  }, [live]);
  const list = live
    ? (rows || []).map((l) => ({
        id: l.id,
        text: l.summary,
        who: l.impersonatedBy ? `${l.actorName} · opened by ${l.impersonatedBy}` : l.actorName,
        school: data.schools.find((s) => s.id === l.schoolId)?.name,
        time: l.createdAt,
        type: l.action.startsWith("batch") ? "print" : l.action.includes("invit") ? "email" : "check",
      }))
    : data.audit;
  return (
    <>
      <PageTitle
        eyebrow="A CLEAR TRAIL"
        title="Every step, accounted for."
        description={
          live
            ? role === "super"
              ? "Every action by schools, agents and administrators."
              : role === "school"
                ? "Actions on your school's records."
                : "Your own actions and your schools' activity."
            : "A browser-local record of changes made while exploring the preview."
        }
      />
      {live && (
        <div className="filters activity-filters">
          {users.length > 0 && (
            <select aria-label="Filter by user" value={filters.userId} onChange={(e) => setFilters({ ...filters, userId: e.target.value })}>
              <option value="">All users</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} · {u.email}
                </option>
              ))}
            </select>
          )}
          {role !== "school" && (
            <select aria-label="Filter by school" value={filters.schoolId} onChange={(e) => setFilters({ ...filters, schoolId: e.target.value })}>
              <option value="">All schools</option>
              {data.schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          <label className="date-filter">
            From <DateInput value={filters.from} onChange={(v) => setFilters({ ...filters, from: v })} />
          </label>
          <label className="date-filter">
            To <DateInput value={filters.to} onChange={(v) => setFilters({ ...filters, to: v })} />
          </label>
        </div>
      )}
      <Panel title="Workspace activity">
        {error && <Callout tone="coral">{error}</Callout>}
        <div className="full-activity">
          {list.map((a) => (
            <div key={a.id}>
              <span className="activity-icon coral">
                <Icon name={a.type} />
              </span>
              <div>
                <strong>{a.text}</strong>
                <small>
                  {[a.who, a.school, new Date(a.time).toLocaleString("en-IN")].filter(Boolean).join(" · ")}
                </small>
              </div>
            </div>
          ))}
        </div>
        {live && rows && !rows.length && <Empty title="No activity found" text="Try a wider date range or clear the filters." />}
        {live && cursor && (
          <div className="panel-footer">
            <Button variant="secondary" onClick={() => load(true)}>
              Load more
            </Button>
          </div>
        )}
      </Panel>
    </>
  );
}

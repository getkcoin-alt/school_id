import React, { useState } from "react";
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
  CardPreview,
} from "../components.jsx";
import {
  studentLink,
  uid,
  fmtDate,
  validateStudent,
  schoolFieldList,
} from "../lib.js";
import { FIELDS } from "../data.js";
import { StudentEditor, studentCustomDetails } from "./Students.jsx";
export function Invitations({ ctx }) {
  const { schoolStudents, data, update, notify, go, school, log } = ctx;
  const [query, setQuery] = useState(""),
    [classNo, setClass] = useState(""),
    [selected, setSelected] = useState([]),
    [compose, setCompose] = useState(false),
    [sent, setSent] = useState(null),
    [subject, setSubject] = useState(
      `${school.name} — complete your school ID details`,
    ),
    [message, setMessage] = useState(
      "Your new school ID starts here. Please check your details, take a clear live photo, and submit your form for school approval.",
    ),
    [outbox, setOutbox] = useState(false),
    [sending, setSending] = useState(false);
  const rows = schoolStudents.filter(
    (s) =>
      s.active &&
      (!classNo || s.classNo === classNo) &&
      `${s.name} ${s.email}`.toLowerCase().includes(query.toLowerCase()),
  );
  const toSend = schoolStudents.filter(
    (s) =>
      selected.includes(s.id) &&
      s.email &&
      !["In review", "Approved", "Submitted for print"].includes(s.status),
  );
  const toggle = (id) =>
    setSelected(
      selected.includes(id)
        ? selected.filter((x) => x !== id)
        : [...selected, id],
    );
  const selectable = rows.filter(
    (s) => !["In review", "Approved", "Submitted for print"].includes(s.status),
  );
  const all =
    selectable.length > 0 && selectable.every((s) => selected.includes(s.id));
  const send = async () => {
    if (sending) return;
    if (ctx.live) {
      setSending(true);
      try {
        const result = await ctx.api.post("/invitations/email", {
          studentIds: toSend.map((student) => student.id),
          message,
        });
        setSent(
          toSend.filter((student) => result.sentIds.includes(student.id)),
        );
        setCompose(false);
        setSelected([]);
        await ctx.reload();
        notify(
          `${result.sent} invitation emails queued.${result.skipped.length ? ` ${result.skipped.length} skipped.` : ""}`,
        );
      } catch (error) {
        notify(error.message, "error");
      } finally {
        setSending(false);
      }
      return;
    }
    const now = new Date().toISOString();
    update((d) =>
      log(
        {
          ...d,
          students: d.students.map((s) =>
            toSend.some((t) => t.id === s.id)
              ? {
                  ...s,
                  status:
                    s.status === "Changes requested"
                      ? "Changes requested"
                      : "Invited",
                  invitedAt: now,
                }
              : s,
          ),
          outbox: [
            ...toSend.map((s) => ({
              id: uid("MAIL"),
              school: school.id,
              student: s.id,
              to: s.email,
              subject,
              message,
              link: studentLink(s.id),
              date: now,
              status: "Simulated",
            })),
            ...d.outbox,
          ],
        },
        `Prepared ${toSend.length} student invitation emails`,
        "email",
      ),
    );
    setSent(toSend);
    setCompose(false);
    setSelected([]);
    notify(
      `${toSend.length} invitation emails added to the demo outbox. No real emails were sent.`,
    );
  };
  return (
    <>
      <PageTitle
        eyebrow="COLLECT, WITHOUT THE CHASING"
        title="A personal link for every student."
        description="Use contacts already held by your school. Students fill in their details; you stay in control."
      >
        {!ctx.live && (
          <Button
            variant="secondary"
            icon="inbox"
            onClick={() => setOutbox(true)}
          >
            Demo outbox{" "}
            <span className="count-pill">
              {data.outbox.filter((m) => m.school === school.id).length}
            </span>
          </Button>
        )}
        <Button
          icon="send"
          disabled={!toSend.length}
          onClick={() => setCompose(true)}
        >
          Invite {toSend.length || "selected"} students
        </Button>
      </PageTitle>
      <div className="channel-grid">
        <div className="channel active">
          <span className="channel-icon">
            <Icon name="email" />
          </span>
          <div>
            <strong>Email invitations</strong>
            <p>Personal links using existing school contacts</p>
          </div>
          <Badge tone="green">
            {ctx.live ? "Available" : "Available in preview"}
          </Badge>
        </div>
        <div className="channel future">
          <span className="channel-icon">
            <Icon name="send" />
          </span>
          <div>
            <strong>WhatsApp invitations</strong>
            <p>The same easy flow, on WhatsApp</p>
          </div>
          <Badge>Phase 2</Badge>
        </div>
      </div>
      <Callout icon="shield">
        {ctx.live
          ? "Email a personal link to each selected student. Students verify their invitation and submit details and a photo for your review."
          : "This preview prepares sample emails and opens the student form."}
      </Callout>
      <Panel
        title="Your invitation list"
        subtitle="Select students who still need to submit their details."
        action={
          <Button variant="text" icon="plus" onClick={() => go("students")}>
            Add or import contacts
          </Button>
        }
      >
        <div className="table-toolbar">
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder="Search students or email"
          />
          <select
            aria-label="Filter invitations by class"
            value={classNo}
            onChange={(e) => setClass(e.target.value)}
          >
            <option value="">All classes</option>
            {data.classes.map((c) => (
              <option key={c} value={c}>
                Class {c}
              </option>
            ))}
          </select>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label="Select eligible invitations"
                    checked={all}
                    onChange={() =>
                      setSelected(
                        all
                          ? selected.filter(
                              (id) => !selectable.some((s) => s.id === id),
                            )
                          : [
                              ...new Set([
                                ...selected,
                                ...selectable.map((s) => s.id),
                              ]),
                            ],
                      )
                    }
                  />
                </th>
                <th>STUDENT</th>
                <th>CLASS</th>
                <th>EMAIL ADDRESS</th>
                <th>STATUS</th>
                <th>PERSONAL LINK</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={"Invite " + s.name}
                      disabled={[
                        "In review",
                        "Approved",
                        "Submitted for print",
                      ].includes(s.status)}
                      checked={selected.includes(s.id)}
                      onChange={() => toggle(s.id)}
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
                  <td>{s.email}</td>
                  <td>
                    <Badge>{s.status}</Badge>
                  </td>
                  <td>
                    <div className="row-actions">
                      <IconButton
                        icon="copy"
                        label={"Copy invitation for " + s.name}
                        onClick={async () => {
                          try {
                            const link = ctx.live
                              ? (
                                  await ctx.api.post("/invitations/link", {
                                    studentId: s.id,
                                  })
                                ).url
                              : studentLink(s.id);
                            await navigator.clipboard.writeText(link);
                            notify(
                              ctx.live
                                ? `Personal link for ${s.name} copied. Earlier links for this student stop working.`
                                : "Demo invitation link copied.",
                            );
                          } catch {
                            notify(
                              "Clipboard unavailable. Open the link and copy its address.",
                              "error",
                            );
                          }
                        }}
                      />
                      {!ctx.live && (
                        <a
                          className="icon-btn"
                          href={studentLink(s.id)}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={"Preview student link for " + s.name}
                          title="Open student link"
                        >
                          <Icon name="external" size={17} />
                        </a>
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
            title="No students found"
            text="Import your existing contacts from the Students page."
          />
        )}
        <div className="table-note">
          <Icon name="help" size={15} />
          Already submitted students are excluded from new invitations. Use
          reminders for pending forms.
        </div>
      </Panel>
      {compose && (
        <Modal
          title="Review your invitation email"
          subtitle={`${toSend.length} recipients · Each email gets a personal student link.`}
          onClose={() => setCompose(false)}
        >
          <div className="modal-body">
            {!ctx.live && (
              <Field label="Subject">
                <input
                  value={subject}
                  required
                  onChange={(e) => setSubject(e.target.value)}
                />
              </Field>
            )}
            <Field label="Message">
              <textarea
                rows="4"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </Field>
            <div className="email-preview">
              <div>
                <Icon name="email" />
                <span>EMAIL PREVIEW</span>
              </div>
              <h3>Hello {toSend[0]?.name.split(" ")[0]},</h3>
              <p>{message}</p>
              <span className="email-cta">
                Complete my school ID <Icon name="arrow" size={14} />
              </span>
              <p className="muted">
                {school.name}
                <br />
                Your school reviews the details before printing.
              </p>
            </div>
            <Callout icon="inbox">
              {ctx.live
                ? "This sends invitation emails to the selected school contacts."
                : "Emails are saved to the demo outbox."}
            </Callout>
          </div>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setCompose(false)}>
              Cancel
            </Button>
            <Button
              disabled={sending || !subject.trim() || !message.trim()}
              icon="send"
              onClick={send}
            >
              {sending
                ? "Sending…"
                : ctx.live
                  ? "Send invitation emails"
                  : "Simulate email invitations"}
            </Button>
          </div>
        </Modal>
      )}
      {sent && (
        <Modal
          title="Your invitations are ready."
          subtitle="Explore exactly what your students will see."
          onClose={() => setSent(null)}
        >
          <div className="modal-body">
            <div className="success-circle">
              <Icon name="check" size={30} />
            </div>
            <h3 className="centered">
              {sent.length}{" "}
              {ctx.live ? "emails queued" : "sample emails prepared"}
            </h3>
            <p className="centered muted">
              {ctx.live
                ? "Each student receives a personal link that expires in 14 days. Students without an email can be sent a copied link."
                : "The demo outbox contains every personal link. No external messages were sent."}
            </p>
            {!ctx.live &&
              sent.slice(0, 3).map((s) => (
                <a
                  className="link-row"
                  key={s.id}
                  href={studentLink(s.id)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Avatar name={s.name} />
                  <span>Open {s.name.split(" ")[0]}’s form</span>
                  <Icon name="external" size={16} />
                </a>
              ))}
          </div>
          <div className="modal-actions">
            <Button
              onClick={() => {
                setSent(null);
                if (!ctx.live) setOutbox(true);
              }}
            >
              {ctx.live ? "Done" : "View demo outbox"}
            </Button>
          </div>
        </Modal>
      )}
      {outbox && (
        <Modal
          wide
          title="Demo email outbox"
          subtitle="Locally saved invitation previews. No email delivery has occurred."
          onClose={() => setOutbox(false)}
        >
          <div className="modal-body">
            {data.outbox.filter((m) => m.school === school.id).length ? (
              data.outbox
                .filter((m) => m.school === school.id)
                .map((m) => (
                  <div className="outbox-item" key={m.id}>
                    <div>
                      <Badge tone="blue">Simulated email</Badge>
                      <small>{fmtDate(m.date)}</small>
                    </div>
                    <h3>{m.subject}</h3>
                    <p>To: {m.to}</p>
                    <p>{m.message}</p>
                    <a href={m.link} target="_blank" rel="noreferrer">
                      Open personal student link{" "}
                      <Icon name="external" size={13} />
                    </a>
                  </div>
                ))
            ) : (
              <Empty
                title="Your outbox is empty"
                text="Select students and simulate your first invitation."
              />
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
export function ReviewQueue({ ctx }) {
  const {
    data,
    update,
    notify,
    school,
    schoolStudents,
    go,
    log,
    role,
    availableSchools,
    setSchoolId,
  } = ctx;
  const [tab, setTab] = useState("In review"),
    [query, setQuery] = useState(""),
    [chosen, setChosen] = useState(null),
    [reason, setReason] = useState(""),
    [edit, setEdit] = useState(null),
    [rejection, setRejection] = useState(false);
  // Students who never used their link can be completed and approved here directly.
  const inTab = (s, t) =>
    t === "Not submitted"
      ? ["Draft", "Invited"].includes(s.status)
      : s.status === t;
  const list = schoolStudents.filter(
    (s) =>
      inTab(s, tab) &&
      `${s.name} ${s.admission}`.toLowerCase().includes(query.toLowerCase()),
  );
  const current = list.find((s) => s.id === chosen) || list[0];
  const canReview = !ctx.live || ctx.permissions.approve;
  React.useEffect(() => {
    if (ctx.focus?.type === "student") {
      setChosen(ctx.focus.id);
      ctx.clearFocus();
    }
  }, [ctx.focus]);
  const approve = () => {
    if (!current) return;
    const fields = schoolFieldList(data, school.id);
    if (
      !current.photo ||
      Object.keys(validateStudent(current, fields)).length
    ) {
      notify(
        "Complete the required ID fields and add a photo before approving.",
        "error",
      );
      return;
    }
    update((d) =>
      log(
        {
          ...d,
          students: d.students.map((s) =>
            s.id === current.id
              ? {
                  ...s,
                  status: "Approved",
                  note: "",
                  approvedAt: new Date().toISOString(),
                }
              : s,
          ),
        },
        `School approved ${current.name} for printing`,
        "review",
      ),
    );
    setChosen(null);
    notify(`${current.name} is approved and ready for printing.`);
  };
  const request = () => {
    update((d) =>
      log(
        {
          ...d,
          students: d.students.map((s) =>
            s.id === current.id
              ? { ...s, status: "Changes requested", note: reason }
              : s,
          ),
        },
        `Requested corrections from ${current.name}`,
        "review",
      ),
    );
    setReason("");
    setRejection(false);
    setChosen(null);
    notify("Correction request saved. The student can update the same form.");
  };
  return (
    <>
      <PageTitle
        eyebrow="THE SCHOOL HAS THE FINAL SAY"
        title="A quick review. A better ID."
        description="Check every detail and photo before approving a card for printing."
      >
        <Button variant="secondary" icon="print" onClick={() => go("printing")}>
          Go to print queue
        </Button>
      </PageTitle>
      {role !== "school" && (
        <div className="school-context-picker">
          <Icon name="school" />
          <select
            aria-label="School to review"
            value={school.id}
            onChange={(e) => {
              setSchoolId(e.target.value);
              setChosen(null);
            }}
          >
            {availableSchools.map((s) => (
              <option value={s.id} key={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="review-tabs">
        {["In review", "Not submitted", "Changes requested", "Approved"].map(
          (t) => (
            <button
              className={t === tab ? "active" : ""}
              key={t}
              onClick={() => {
                setTab(t);
                setChosen(null);
              }}
            >
              {t}
              <span>{schoolStudents.filter((s) => inTab(s, t)).length}</span>
            </button>
          ),
        )}
      </div>
      <div className="review-layout">
        <Panel className="review-list">
          <div className="padded">
            <SearchBox
              value={query}
              onChange={setQuery}
              placeholder="Find a submission"
            />
          </div>
          {list.map((s) => (
            <button
              className={`review-person ${current?.id === s.id ? "active" : ""}`}
              key={s.id}
              onClick={() => {
                setChosen(s.id);
                setRejection(false);
              }}
            >
              <Avatar name={s.name} photo={s.photo} size={42} />
              <div>
                <strong>{s.name}</strong>
                <small>
                  Class {s.classNo} – {s.section} · {s.admission}
                </small>
              </div>
              <Icon name="chevron" size={15} />
            </button>
          ))}
          {!list.length && (
            <Empty
              title="All clear here"
              text="No submissions match this view."
            />
          )}
        </Panel>
        <Panel className="review-detail">
          {current && list.some((s) => s.id === current.id) ? (
            <>
              <div className="panel-header">
                <div>
                  <h2>{current.name}</h2>
                  <p>
                    {current.admission
                      ? `Adm. no. ${current.admission} · `
                      : ""}
                    {school.name}
                  </p>
                </div>
                <Badge>{current.status}</Badge>
              </div>
              <div className="review-content">
                <div className="review-card">
                  <CardPreview
                    student={current}
                    school={school}
                    design={ctx.design}
                  />
                  <span className="preview-caption">
                    <Icon name="eye" size={14} />
                    Live card preview
                  </span>
                </div>
                <div className="review-facts">
                  <div className="review-photo-meta">
                    <Icon name="camera" />
                    <div>
                      <strong>
                        {["Live camera", "Live camera capture"].includes(
                          current.photoSource,
                        )
                          ? "Live camera photo"
                          : current.photoSource === "Demo capture"
                            ? "Demo camera photo"
                            : "Sample / uploaded photo"}
                      </strong>
                      <p>
                        {current.captureAt
                          ? new Date(current.captureAt).toLocaleString()
                          : ctx.live
                            ? "Photo on school record"
                            : "Illustration used for this preview"}
                      </p>
                    </div>
                    <Badge
                      tone={
                        ["Live camera", "Live camera capture"].includes(
                          current.photoSource,
                        )
                          ? "green"
                          : "gray"
                      }
                    >
                      {["Live camera", "Live camera capture"].includes(
                        current.photoSource,
                      )
                        ? "Captured"
                        : ctx.live
                          ? "Uploaded"
                          : "Preview"}
                    </Badge>
                  </div>
                  <dl className="details-list">
                    {FIELDS.filter(
                      ([key]) =>
                        (
                          data.fieldScope[school.id] || data.enabledFields
                        ).includes(key) && current[key],
                    ).map(([key, label]) => (
                      <div key={key}>
                        <dt>{label}</dt>
                        <dd>{String(current[key]).toUpperCase()}</dd>
                      </div>
                    ))}
                    {studentCustomDetails(data, current.school, current)}
                  </dl>
                </div>
              </div>
              <div className="review-bottom">
                {["Draft", "Invited"].includes(current.status) && (
                  <Callout icon="edit">
                    Not submitted by the student. You can fill in the details
                    and photo with Edit manually and approve directly; the
                    student link is optional.
                  </Callout>
                )}
                <Callout icon="shield">
                  Compare the submitted photo and details with the school’s
                  records before approving the card.
                </Callout>
                {current.note && (
                  <Callout tone="amber">
                    Correction requested: {current.note}
                  </Callout>
                )}
                {rejection ? (
                  <div className="correction-form">
                    <Field label="What should the student correct?" required>
                      <textarea
                        rows="3"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Be specific, e.g. retake the photo with your face centered."
                      />
                    </Field>
                    <div className="button-row">
                      <Button
                        variant="secondary"
                        onClick={() => setRejection(false)}
                      >
                        Cancel
                      </Button>
                      <Button disabled={!reason.trim()} onClick={request}>
                        Request correction
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="review-actions">
                    <Button
                      variant="secondary"
                      icon="edit"
                      onClick={() => setEdit(current)}
                    >
                      Edit manually
                    </Button>
                    {canReview && current.status !== "Approved" && (
                      <>
                        <Button
                          variant="secondary"
                          icon="refresh"
                          onClick={() => setRejection(true)}
                        >
                          Request changes
                        </Button>
                        <Button icon="check" onClick={approve}>
                          Approve for printing
                        </Button>
                      </>
                    )}
                    {current.status === "Approved" && (
                      <Button icon="print" onClick={() => go("printing")}>
                        Continue to printing
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </>
          ) : (
            <Empty
              title="You’re all caught up."
              text="New student submissions will appear here for your review."
              action={
                <Button
                  variant="secondary"
                  icon="email"
                  onClick={() => go("invitations")}
                >
                  Check invitations
                </Button>
              }
            />
          )}
        </Panel>
      </div>
      {edit && (
        <StudentEditor ctx={ctx} student={edit} onClose={() => setEdit(null)} />
      )}
    </>
  );
}

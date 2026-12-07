import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  MapPin,
  ArrowUpRight,
  ArrowRight,
  Menu,
  X,
  Plus,
  Home,
  Inbox,
  UserRound,
  Navigation,
  Lock,
  Link2,
  LocateFixed,
  Map,
  Footprints,
  Camera,
  Flag,
  Shield,
  Route,
  Copy,
  Check,
  ChevronLeft,
  Bike,
  Car,
  Globe,
  ImagePlus,
  Trash2,
} from "lucide-react";
import QRCode from "qrcode";
import { load, persist, uid, sample, newAddress, guestView } from "./demo";
import "./style.css";

const url = (path) => "#" + path;
const go = (path) => {
  location.hash = path;
};
const btn = (path, label, kind = "primary") => (
  <a className={"btn " + kind} href={url(path)}>
    {label}
  </a>
);
const num = (v) => Number(v);
const local = (date) =>
  new Date(date).toLocaleString("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
  });
function Brand() {
  return (
    <a className="brand" href="#/">
      <span>
        <MapPin size={23} />
      </span>
      NaHere<span className="dot">.</span>
    </a>
  );
}
function Header() {
  const [open, set] = useState(false);
  return (
    <header className="top">
      <div className="wrap nav">
        <Brand />
        <button
          className="icon menu"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          onClick={() => set(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
        <nav
          className={open ? "open" : ""}
          aria-label="Main navigation"
          onClick={() => set(false)}
        >
          <a href="#/how">How it works</a>
          <a href="#/find">Find an address</a>
          <a href="#/login">Sign in</a>
          {btn(
            "/register",
            <>
              Get started <ArrowUpRight size={17} />
            </>,
          )}
        </nav>
      </div>
    </header>
  );
}
function Landing() {
  return (
    <>
      <Header />
      <main>
        <section className="wrap hero">
          <div className="hero-copy">
            <div className="pill">
              <span /> Made for finding your way in Nigeria
            </div>
            <h1>
              They’ll find
              <br />
              your <em>actual gate.</em>
            </h1>
            <p>
              Pin your entrance, add the landmarks people know, and send one
              link. Your rider, your visitor, anyone coming over can see exactly
              where to go.
            </p>
            <div className="button-row">
              {btn(
                "/register",
                <>
                  Create your address <ArrowRight size={20} />
                </>,
              )}
              {btn(
                "/s/demo",
                <>
                  See an example <ArrowUpRight size={17} />
                </>,
                "outline",
              )}
            </div>
            <small>
              <Lock size={15} /> You choose who can see your address.
            </small>
          </div>
          <div className="hero-image">
            <img
              src="./hero.webp"
              alt="A delivery rider stopped near a yellow compound gate"
            />
            <div className="photo-tag">
              <span>
                <MapPin size={24} />
              </span>
              <div>
                <strong>Yellow gate, Yaba</strong>
                <small>Turn left after the pharmacy</small>
              </div>
              <Check size={19} />
            </div>
          </div>
        </section>
        <section className="wrap how">
          <p className="eyebrow">HOW IT WORKS</p>
          <h2>
            From “I dey where?”
            <br />
            to “I don reach.”
          </h2>
          <div className="three">
            <article>
              <MapPin />
              <h3>Drop two pins</h3>
              <p>One for the building, one for where people should enter.</p>
            </article>
            <article>
              <Footprints />
              <h3>Add a landmark</h3>
              <p>
                The pharmacy, the blue kiosk, the gate your rider can actually
                spot.
              </p>
            </article>
            <article>
              <Link2 />
              <h3>Send one link</h3>
              <p>
                Share it on WhatsApp or copy the link. Guests can open it
                without signing up.
              </p>
            </article>
          </div>
        </section>
      </main>
      <footer>
        <div className="wrap nav">
          <Brand />
          <div className="button-row">
            {btn("/find", "Find an address", "outline")}
            {btn("/app", "Open demo dashboard")}
          </div>
        </div>
      </footer>
    </>
  );
}
function How() {
  return (
    <>
      <Header />
      <main className="wrap section">
        <h1>How NaHere works</h1>
        <div className="three">
          {[
            [
              MapPin,
              "Pin your building and entrance",
              "Choose where visitors should come in.",
            ],
            [
              Footprints,
              "Give a landmark",
              "Use a shop, junction or gate colour people recognize.",
            ],
            [
              Link2,
              "Share directions",
              "Guests can follow your link without an account.",
            ],
          ].map(([Icon, title, copy]) => (
            <article key={title}>
              <Icon />
              <h3>{title}</h3>
              <p>{copy}</p>
            </article>
          ))}
        </div>
        <br />
        {btn("/s/demo", "Try a guest link")}
      </main>
    </>
  );
}
function Frame({ children, path, profile }) {
  const links = [
    ["/app", Home, "Dashboard"],
    ["/addresses", MapPin, "Addresses"],
    ["/inbox", Inbox, "Inbox"],
    ["/rider", Bike, "Rider view"],
    ["/profile", UserRound, "Profile"],
    ["/admin", Shield, "Moderation"],
  ];
  return (
    <div className="shell">
      <aside>
        <Brand />
        <p className="demo">DEMO WORKSPACE</p>
        <nav aria-label="Workspace">
          {links.map(([href, Icon, label]) => (
            <a
              key={href}
              className={
                path === href ||
                (href === "/addresses" && path.startsWith(href + "/"))
                  ? "active"
                  : ""
              }
              href={url(href)}
            >
              <Icon size={19} />
              {label}
            </a>
          ))}
        </nav>
      </aside>
      <div className="shell-content">
        <div className="appbar">
          <span>
            <MapPin size={16} /> Nigeria
          </span>
          <button
            onClick={() => go("/profile")}
            className="avatar"
            aria-label="Open profile"
          >
            {profile.displayName.slice(0, 1)}
          </button>
        </div>
        <main className="workspace">{children}</main>
      </div>
    </div>
  );
}
function Title({ back, title, children, sub }) {
  return (
    <>
      <div className="title">
        {back && (
          <a href={url(back)} className="back">
            <ChevronLeft size={17} /> Back
          </a>
        )}
        <div className="title-row">
          <div>
            <h1>{title}</h1>
            {sub && <p>{sub}</p>}
          </div>
          {children}
        </div>
      </div>
    </>
  );
}
function Empty({ title, children }) {
  return (
    <div className="card empty">
      <MapPin size={30} />
      <h3>{title}</h3>
      {children}
    </div>
  );
}
function Field({ label, children, ...props }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children ?? <input {...props} />}
    </label>
  );
}
function Notice({ children, error = false }) {
  return (
    <p
      className={"notice " + (error ? "error" : "")}
      role={error ? "alert" : "status"}
    >
      {children}
    </p>
  );
}
function Auth({ type, save }) {
  const register = type === "register";
  return (
    <>
      <Header />
      <main className="auth">
        <div className="auth-art">
          <MapPin size={54} />
          <h2>Give people a place to start.</h2>
          <p>The right gate, the first time.</p>
        </div>
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            const d = Object.fromEntries(new FormData(e.target));
            if (register)
              save({
                displayName: d.displayName,
                handle: d.handle,
                email: d.email,
                role: d.role,
              });
            go("/app");
          }}
        >
          <h1>{register ? "Create your account" : "Welcome back"}</h1>
          <p>Preview mode. Use sample details.</p>
          {register && (
            <>
              <Field label="Full name" name="displayName" required />
              <Field label="Username" name="handle" required />
              <Field label="I use NaHere as">
                <select name="role">
                  <option value="USER">Resident</option>
                  <option value="RIDER">Rider</option>
                </select>
              </Field>
            </>
          )}
          <Field label="Email address" name="email" type="email" required />
          <Field
            label="Password"
            name="password"
            type="password"
            minLength={8}
            required
          />
          <button className="btn primary">
            {register ? "Create account" : "Sign in"}
          </button>
          {btn("/app", "Explore demo", "outline")}
          <a href={url(register ? "/login" : "/register")}>
            {register
              ? "Already have an account? Sign in"
              : "New here? Create an account"}
          </a>
        </form>
      </main>
    </>
  );
}
function MapArt({ label = "Yellow gate", route = false }) {
  return (
    <div
      className={"map-art " + (route ? "with-route" : "")}
      role="img"
      aria-label={"Illustrative map showing " + label}
    >
      <span className="road r1" />
      <span className="road r2" />
      <span className="road r3" />
      <span className="map-label">AKOKA ROAD</span>
      {route && <span className="map-path" />}
      <div className="map-pin">
        <MapPin size={22} />
        <b>{label}</b>
      </div>
      <small>Illustrative map</small>
    </div>
  );
}
function AddressCards({ items }) {
  return items.length ? (
    <div className="address-list">
      {items.map((a) => (
        <a
          key={a.id}
          href={url("/addresses/" + a.id)}
          className="card address-card"
        >
          <div className="tile">
            <MapPin />
          </div>
          <div>
            <h3>{a.label}</h3>
            <p>{a.addressText}</p>
            <span className="badge">
              {a.visibility === "PRIVATE" ? (
                <Lock size={13} />
              ) : (
                <Globe size={13} />
              )}{" "}
              {a.visibility.toLowerCase()}
            </span>
          </div>
          <ArrowUpRight size={20} />
        </a>
      ))}
    </div>
  ) : (
    <Empty title="No addresses yet">
      {btn("/addresses/new", "Create an address")}
    </Empty>
  );
}
function Dashboard({ profile, items, count }) {
  return (
    <>
      <section className="dashboard-hero">
        <div>
          <div className="pill">
            <span /> Your workspace
          </div>
          <h1>How far, {profile.displayName.split(" ")[0]}?</h1>
          <p>Save the places people are always asking you to find.</p>
          {btn(
            "/addresses/new",
            <>
              <Plus size={19} /> Create an address
            </>,
          )}
        </div>
        <div className="dashboard-pin">
          <MapPin size={118} strokeWidth={1.3} />
        </div>
      </section>
      <div className="stats">
        <div className="card">
          <strong>{items.length}</strong>
          <span>Saved addresses</span>
        </div>
        <div className="card">
          <strong>{count}</strong>
          <span>In your inbox</span>
        </div>
      </div>
      <Title title="Your addresses">
        {btn("/addresses", "View all", "outline")}
      </Title>
      <AddressCards items={items.slice(0, 4)} />
    </>
  );
}
const emptyPin = { latitude: "", longitude: "" };
function PinInput({ label, pin, change }) {
  const [msg, set] = useState("");
  return (
    <div className="stack">
      <div className="two">
        <Field
          label={label + " latitude"}
          type="number"
          step="any"
          min="-90"
          max="90"
          value={pin.latitude}
          required
          onChange={(e) => change({ ...pin, latitude: e.target.value })}
        />
        <Field
          label={label + " longitude"}
          type="number"
          step="any"
          min="-180"
          max="180"
          value={pin.longitude}
          required
          onChange={(e) => change({ ...pin, longitude: e.target.value })}
        />
      </div>
      <div className="button-row">
        <button
          type="button"
          className="btn outline"
          onClick={() => {
            if (!navigator.geolocation)
              return set("Enter coordinates manually.");
            set("Getting your location…");
            navigator.geolocation.getCurrentPosition(
              ({ coords }) => {
                change({
                  latitude: coords.latitude,
                  longitude: coords.longitude,
                });
                set("Position added. Check it before saving.");
              },
              () =>
                set("Couldn’t get your location. Enter coordinates manually."),
              { timeout: 8000 },
            );
          }}
        >
          <LocateFixed size={17} /> Use my location
        </button>
        <button
          type="button"
          className="btn subtle"
          onClick={() =>
            change(
              label === "Building"
                ? sample.building
                : {
                    latitude: sample.entrances[0].latitude,
                    longitude: sample.entrances[0].longitude,
                  },
            )
          }
        >
          Use example pin
        </button>
      </div>
      {msg && <Notice>{msg}</Notice>}
    </div>
  );
}
function Wizard({ existing, save }) {
  const [step, set] = useState(0);
  const [draft, D] = useState(
    existing
      ? structuredClone(existing)
      : {
          label: "",
          addressText: "",
          building: emptyPin,
          entrances: [
            { id: uid(), label: "", notes: "", primary: true, ...emptyPin },
          ],
          landmarks: [],
          visibility: "PRIVATE",
          postalCode: "",
        },
  );
  const gate = draft.entrances[0];
  const field = (key, val) => D((d) => ({ ...d, [key]: val }));
  const gateField = (data) =>
    field("entrances", [{ ...gate, ...data }, ...draft.entrances.slice(1)]);
  const steps = ["Building", "Entrance", "Details", "Landmarks", "Review"];
  return (
    <>
      <Title
        back={existing ? "/addresses/" + existing.id : "/addresses"}
        title={existing ? "Edit address" : "Create an address"}
        sub="Give people enough detail to find your entrance."
      />
      <div className="steps" aria-label="Address setup progress">
        {steps.map((s, i) => (
          <span
            aria-current={i === step ? "step" : undefined}
            className={i === step ? "current" : i < step ? "completed" : ""}
            key={s}
          >
            <b>{i < step ? "✓" : i + 1}</b>
            {s}
          </span>
        ))}
      </div>
      <form
        className="card stack wizard"
        onSubmit={(e) => {
          e.preventDefault();
          if (step < 4) {
            set(step + 1);
            return;
          }
          save({
            ...draft,
            building: {
              latitude: num(draft.building.latitude),
              longitude: num(draft.building.longitude),
            },
            entrances: draft.entrances.map((g) => ({
              ...g,
              latitude: num(g.latitude),
              longitude: num(g.longitude),
            })),
          });
        }}
      >
        {step === 0 && (
          <>
            <h2>Pin the building</h2>
            <MapArt label="Building pin" />
            <PinInput
              label="Building"
              pin={draft.building}
              change={(p) => field("building", p)}
            />
          </>
        )}
        {step === 1 && (
          <>
            <h2>Where should people enter?</h2>
            <MapArt label={gate.label || "Entrance pin"} />
            <Field
              label="Entrance name"
              value={gate.label}
              onChange={(e) => gateField({ label: e.target.value })}
              required
              placeholder="e.g. Yellow gate"
            />
            <PinInput label="Entrance" pin={gate} change={gateField} />
            <Field label="Entrance instructions">
              <textarea
                value={gate.notes}
                onChange={(e) => gateField({ notes: e.target.value })}
                placeholder="After the pharmacy, turn left."
              />
            </Field>
          </>
        )}
        {step === 2 && (
          <>
            <h2>Give your place a name</h2>
            <Field
              label="Address label"
              value={draft.label}
              onChange={(e) => field("label", e.target.value)}
              required
              placeholder="e.g. My place in Yaba"
            />
            <Field
              label="Street, area and city"
              value={draft.addressText}
              onChange={(e) => field("addressText", e.target.value)}
              required
              placeholder="e.g. Akoka, Yaba, Lagos"
            />
            <Field
              label="Postcode (optional)"
              value={draft.postalCode ?? ""}
              onChange={(e) => field("postalCode", e.target.value)}
              inputMode="numeric"
              pattern="[0-9]{6}"
            />
          </>
        )}
        {step === 3 && (
          <>
            <h2>Add a landmark</h2>
            <p>What will someone see just before they reach the gate?</p>
            <Field
              label="Landmark (optional)"
              value={draft.landmarks[0]?.label ?? ""}
              onChange={(e) =>
                field(
                  "landmarks",
                  e.target.value
                    ? [
                        {
                          id: draft.landmarks[0]?.id ?? uid(),
                          label: e.target.value,
                          notes: draft.landmarks[0]?.notes ?? "",
                        },
                        ...draft.landmarks.slice(1),
                      ]
                    : draft.landmarks.slice(1),
                )
              }
              placeholder="e.g. Blue kiosk"
            />
          </>
        )}
        {step === 4 && (
          <>
            <h2>Review and choose who can see it</h2>
            <div className="summary">
              <strong>{draft.label}</strong>
              <p>{draft.addressText}</p>
              <p>
                <MapPin size={16} /> {gate.label}
              </p>
              {gate.notes && <p>{gate.notes}</p>}
            </div>
            <Field label="Visibility">
              <select
                value={draft.visibility}
                onChange={(e) => field("visibility", e.target.value)}
              >
                <option value="PRIVATE">
                  Private · only people you share with
                </option>
                <option value="PUBLIC">
                  Public · anyone with the address code
                </option>
              </select>
            </Field>
          </>
        )}
        <div className="button-row">
          {step > 0 && (
            <button
              type="button"
              className="btn outline"
              onClick={() => set(step - 1)}
            >
              Previous
            </button>
          )}
          <button className="btn primary">
            {step === 4 ? "Save address" : "Continue"} <ArrowRight size={18} />
          </button>
        </div>
      </form>
    </>
  );
}
function AddressOverview({ a, update }) {
  const gate = a.entrances.find((g) => g.primary) ?? a.entrances[0];
  return (
    <>
      <Title back="/addresses" title={a.label} sub={a.addressText}>
        {btn(
          "/addresses/" + a.id + "/share",
          <>
            <Link2 size={17} /> Share address
          </>,
        )}
      </Title>
      <div className="two">
        <div className="card stack">
          <MapArt label={gate?.label} />
          <h2>{gate?.label ?? "Add an entrance"}</h2>
          <p>{gate?.notes}</p>
          <span className="badge">
            <Lock size={14} /> {a.visibility.toLowerCase()} · {a.code}
          </span>
        </div>
        <div className="card stack">
          <h2>Manage address</h2>
          {[
            ["edit", "Edit details"],
            ["entrances", "Entrances"],
            ["landmarks", "Landmarks"],
            ["photos", "Entrance photos"],
            ["traces", "RouteTrace"],
            ["reports", "Reports"],
            ["navigate", "Preview directions"],
          ].map(([p, t]) => (
            <a
              className="nav-row"
              href={url("/addresses/" + a.id + "/" + p)}
              key={p}
            >
              {t}
              <ArrowUpRight size={17} />
            </a>
          ))}
          <button
            className="btn danger"
            onClick={() => {
              if (confirm("Archive this address and disable access?")) {
                update({ ...a, archived: true });
                go("/addresses");
              }
            }}
          >
            Archive address
          </button>
        </div>
      </div>
    </>
  );
}
function Shares({ a, update }) {
  const [mode, M] = useState("LINK"),
    [selected, S] = useState(""),
    [qr, Q] = useState(""),
    [msg, setMsg] = useState("");
  const active = a.shares.find(
    (g) => g.id === selected && !g.revoked && g.kind === "LINK",
  );
  const link = active
    ? location.href.split("#")[0] + url("/s/" + active.id)
    : "";
  useEffect(() => {
    if (!link) {
      Q("");
      return;
    }
    let keep = true;
    QRCode.toDataURL(link, { width: 190, margin: 2 })
      .then((v) => keep && Q(v))
      .catch(() => keep && Q(""));
    return () => {
      keep = false;
    };
  }, [link]);
  return (
    <>
      <Title
        back={"/addresses/" + a.id}
        title="Share your address"
        sub={a.label}
      />
      <div className="two">
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const g = {
              id: uid(),
              kind: mode,
              handle: f.get("handle"),
              expiresAt: new Date(
                Date.now() + Number(f.get("hours") ?? 24) * 3600000,
              ).toISOString(),
            };
            update({ ...a, shares: [g, ...a.shares] });
            S(g.id);
            setMsg(
              mode === "DIRECT"
                ? "Mock direct share added. Use demo inbox to preview receiving an address."
                : "Guest link created. It works in this browser profile.",
            );
          }}
        >
          <h2>Give access</h2>
          <Field label="Share with">
            <select value={mode} onChange={(e) => M(e.target.value)}>
              <option value="LINK">Anyone with the guest link</option>
              <option value="DIRECT">A NaHere account</option>
            </select>
          </Field>
          {mode === "LINK" ? (
            <Field label="Link expires after">
              <select name="hours">
                <option value="24">24 hours</option>
                <option value="1">1 hour</option>
                <option value="168">7 days</option>
              </select>
            </Field>
          ) : (
            <Field
              label="Recipient handle"
              name="handle"
              required
              placeholder="amaka"
            />
          )}
          <button className="btn primary">
            {mode === "LINK" ? "Create guest link" : "Share directly"}
          </button>
          {msg && <Notice>{msg}</Notice>}
          {active && (
            <>
              <Field label="Guest link" readOnly value={link} />
              <div className="button-row">
                <button
                  type="button"
                  className="btn outline"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(link);
                      setMsg("Link copied.");
                    } catch {
                      setMsg("Select and copy the link above.");
                    }
                  }}
                >
                  <Copy size={16} /> Copy link
                </button>
                {btn("/s/" + active.id, "Open link", "subtle")}
              </div>
              {qr && (
                <div className="qr">
                  <img
                    src={qr}
                    width="190"
                    height="190"
                    alt="QR code for the local preview link"
                  />
                  <small>Works with the same browser’s preview data.</small>
                </div>
              )}
            </>
          )}
        </form>
        <div className="card stack">
          <h2>Who has access</h2>
          {!a.shares.length && (
            <p>Links and account grants will appear here.</p>
          )}
          {a.shares.map((g) => (
            <div className="nav-row" key={g.id}>
              <div>
                <strong>
                  {g.kind === "LINK" ? "Guest link" : "@" + g.handle}
                </strong>
                <small>
                  {g.revoked
                    ? "Revoked"
                    : Date.parse(g.expiresAt) < Date.now()
                      ? "Expired"
                      : "Until " + local(g.expiresAt)}
                </small>
              </div>
              {!g.revoked && (
                <button
                  className="btn danger"
                  onClick={() => {
                    if (confirm("Revoke this access?")) {
                      update({
                        ...a,
                        shares: a.shares.map((item) =>
                          item.id === g.id ? { ...item, revoked: true } : item,
                        ),
                      });
                      setMsg("Access revoked.");
                    }
                  }}
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
const labels = {
  entrances: "Entrances",
  landmarks: "Landmarks",
  photos: "Entrance photos",
  traces: "RouteTrace",
  reports: "Reports",
};
function Manage({ a, type, update }) {
  const [editing, E] = useState(null),
    [msg, M] = useState("");
  const [pin, P] = useState(emptyPin);
  const [points, Q] = useState([]),
    [file, F] = useState(null);
  const [recording, R] = useState(false);
  const watch = useRef(null);
  const rows = a[type];
  const owner = "/addresses/" + a.id;
  function stop() {
    if (watch.current !== null)
      navigator.geolocation?.clearWatch(watch.current);
    watch.current = null;
    R(false);
  }
  useEffect(() => {
    const hidden = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      if (watch.current !== null)
        navigator.geolocation?.clearWatch(watch.current);
    };
  }, []);
  function write(row) {
    update({
      ...a,
      [type]: editing
        ? rows.map((x) => (x.id === editing.id ? row : x))
        : [...rows, row],
    });
    E(null);
    P(emptyPin);
    F(null);
    Q([]);
    M("Saved in this browser.");
  }
  function modify(id, data) {
    update({
      ...a,
      [type]: rows.map((x) => (x.id === id ? { ...x, ...data } : x)),
    });
  }
  function remove(row) {
    if (type === "entrances" && row.primary)
      return M("Choose another primary entrance before removing this one.");
    if (confirm("Remove " + row.label + "?"))
      update({ ...a, [type]: rows.filter((x) => x.id !== row.id) });
  }
  function submit(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    const entry = {
      id: editing?.id ?? uid(),
      label: f.label,
      notes: f.notes ?? "",
    };
    if (type === "entrances")
      Object.assign(entry, pin, {
        latitude: num(pin.latitude),
        longitude: num(pin.longitude),
        primary: editing?.primary ?? !rows.length,
      });
    if (type === "traces") {
      if (points.length < 2) return M("Add at least two points before saving.");
      Object.assign(entry, {
        points,
        entranceId: f.entranceId,
        mode: f.mode,
        published: false,
      });
    }
    if (type === "photos") {
      if (!file) return M("Pick an image first.");
      Object.assign(entry, { src: file, entranceId: f.entranceId });
    }
    write(entry);
    e.currentTarget.reset();
  }
  return (
    <>
      <Title back={owner} title={labels[type]} sub={a.label} />
      <div className="two">
        <div className="card stack">
          <h2>
            {type === "reports"
              ? "Incoming reports"
              : "Saved " + labels[type].toLowerCase()}
          </h2>
          {!rows.length && <p>Nothing here yet.</p>}
          {rows.map((row) => (
            <div key={row.id} className="manage-row">
              <strong>{row.label}</strong>
              {row.notes && <p>{row.notes}</p>}
              {row.src && (
                <img className="photo" src={row.src} alt={row.label} />
              )}
              <div className="button-row">
                {type === "reports" ? (
                  <>
                    <span className="badge">{row.status}</span>
                    <button
                      className="btn outline"
                      onClick={() => modify(row.id, { status: "RESOLVED" })}
                    >
                      Resolve
                    </button>
                    <button
                      className="btn subtle"
                      onClick={() => modify(row.id, { status: "DISMISSED" })}
                    >
                      Dismiss
                    </button>
                  </>
                ) : (
                  <>
                    {type === "entrances" &&
                      (row.primary ? (
                        <span className="badge">Primary</span>
                      ) : (
                        <button
                          className="btn subtle"
                          onClick={() =>
                            update({
                              ...a,
                              entrances: rows.map((g) => ({
                                ...g,
                                primary: g.id === row.id,
                              })),
                            })
                          }
                        >
                          Make primary
                        </button>
                      ))}
                    {type === "traces" && (
                      <>
                        <span className="badge">
                          {row.points.length} points
                        </span>
                        <button
                          className="btn outline"
                          onClick={() =>
                            modify(row.id, { published: !row.published })
                          }
                        >
                          {row.published ? "Unpublish" : "Publish trace"}
                        </button>
                      </>
                    )}
                    {type !== "photos" && (
                      <button
                        className="btn outline"
                        onClick={() => {
                          E(row);
                          if (type === "entrances") P(row);
                          if (type === "traces") Q(row.points);
                        }}
                      >
                        Edit
                      </button>
                    )}
                    {type === "landmarks" && rows.indexOf(row) > 0 && (
                      <button
                        className="btn subtle"
                        onClick={() => {
                          const copy = [...rows],
                            i = copy.indexOf(row);
                          [copy[i - 1], copy[i]] = [copy[i], copy[i - 1]];
                          update({ ...a, landmarks: copy });
                        }}
                      >
                        Move up
                      </button>
                    )}
                    <button className="btn danger" onClick={() => remove(row)}>
                      <Trash2 size={15} /> Remove
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
        {type === "reports" ? (
          <div className="card stack">
            <Flag />
            <h2>Review reported issues</h2>
            <p>
              Use the guest or rider preview to submit a correction. Review it
              here before changing the address.
            </p>
            {btn(owner + "/navigate", "Open rider preview", "outline")}
          </div>
        ) : (
          <form
            key={editing?.id ?? "new"}
            className="card stack"
            onSubmit={submit}
          >
            <h2>
              {editing
                ? "Edit item"
                : type === "traces"
                  ? "Record a route"
                  : type === "photos"
                    ? "Add a photo"
                    : "Add an item"}
            </h2>
            <Field
              label="Name"
              name="label"
              defaultValue={editing?.label}
              required
            />
            {(type === "entrances" || type === "landmarks") && (
              <Field
                label="Directions or note"
                name="notes"
                defaultValue={editing?.notes}
              />
            )}
            {type === "entrances" && (
              <PinInput label="Entrance" pin={pin} change={P} />
            )}
            {(type === "traces" || type === "photos") && (
              <Field label="Entrance">
                <select name="entranceId" defaultValue={editing?.entranceId}>
                  {a.entrances.map((g) => (
                    <option value={g.id} key={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {type === "photos" && (
              <Field label="Image">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  required
                  onChange={(e) => {
                    const image = e.target.files?.[0];
                    F(null);
                    if (!image || image.size > 1500000) {
                      M(
                        "Choose a PNG, JPEG or WebP under 1.5 MB for the preview.",
                      );
                      return;
                    }
                    const r = new FileReader();
                    r.onload = () => F(String(r.result));
                    r.readAsDataURL(image);
                  }}
                />
              </Field>
            )}
            {type === "traces" && (
              <>
                <MapArt route={points.length > 1} />
                <Field label="Travel mode">
                  <select name="mode" defaultValue={editing?.mode}>
                    <option>WALK</option>
                    <option>DRIVE</option>
                    <option>BICYCLE</option>
                  </select>
                </Field>
                <p>
                  {points.length} points · Record only while this tab is
                  visible.
                </p>
                <div className="button-row">
                  <button
                    type="button"
                    className="btn outline"
                    disabled={recording}
                    onClick={() => {
                      if (!navigator.geolocation)
                        return M(
                          "Location is unavailable. Try example points.",
                        );
                      R(true);
                      watch.current = navigator.geolocation.watchPosition(
                        ({ coords, timestamp }) =>
                          Q((p) => [
                            ...p,
                            {
                              latitude: coords.latitude,
                              longitude: coords.longitude,
                              accuracy: coords.accuracy,
                              timestamp: new Date(timestamp).toISOString(),
                            },
                          ]),
                        () => {
                          stop();
                          M(
                            "Location unavailable or denied. Try example points.",
                          );
                        },
                      );
                    }}
                  >
                    Start recording
                  </button>
                  <button
                    type="button"
                    className="btn outline"
                    disabled={!recording}
                    onClick={stop}
                  >
                    Stop
                  </button>
                  <button
                    type="button"
                    className="btn subtle"
                    disabled={recording}
                    onClick={() =>
                      Q(
                        [sample.building, sample.entrances[0]].map(
                          ({ latitude, longitude }, i) => ({
                            latitude,
                            longitude,
                            accuracy: 10,
                            timestamp: new Date(
                              Date.now() + i * 1000,
                            ).toISOString(),
                          }),
                        ),
                      )
                    }
                  >
                    Use example points
                  </button>
                  <button
                    type="button"
                    className="btn subtle"
                    disabled={recording || !points.length}
                    onClick={() => Q(points.slice(0, -1))}
                  >
                    Trim last point
                  </button>
                </div>
              </>
            )}
            <button className="btn primary" disabled={recording}>
              {type === "traces" ? "Save draft" : "Save"}
            </button>
            {editing && (
              <button
                type="button"
                className="btn outline"
                onClick={() => {
                  E(null);
                  P(emptyPin);
                  Q([]);
                }}
              >
                Cancel edit
              </button>
            )}
            {msg && <Notice>{msg}</Notice>}
          </form>
        )}
      </div>
    </>
  );
}
function Destination({ a, back, onReport, hidden = false }) {
  const [gate, G] = useState(
      a?.entrances.find((x) => x.primary)?.id ?? a?.entrances[0]?.id,
    ),
    [mode, M] = useState("WALK"),
    [show, S] = useState(false),
    [reported, R] = useState(false),
    [open, O] = useState(false);
  if (!a || hidden)
    return (
      <main className="wrap section">
        <Empty title="This address is unavailable">
          <p>The link may have expired or been revoked.</p>
          {btn("/find", "Find another address")}
        </Empty>
      </main>
    );
  const entrance = a.entrances.find((g) => g.id === gate) ?? a.entrances[0];
  return (
    <main className={back ? "" : "wrap section guest"}>
      <Title back={back} title={a.label} sub={a.addressText} />
      <div className="two">
        <div className="card stack">
          <MapArt label={entrance?.label} route={show} />
          <div className="button-row">
            {[
              [Footprints, "WALK", "Walk"],
              [Car, "DRIVE", "Drive"],
              [Bike, "TWO_WHEELER", "Ride"],
            ].map(([Icon, value, label]) => (
              <button
                className={"btn " + (mode === value ? "primary" : "outline")}
                aria-pressed={mode === value}
                key={value}
                onClick={() => {
                  M(value);
                  S(false);
                }}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </div>
          <Field label="Choose an entrance">
            <select
              value={entrance?.id ?? ""}
              onChange={(e) => {
                G(e.target.value);
                S(false);
              }}
            >
              {a.entrances.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
          </Field>
          <button className="btn primary" onClick={() => S(true)}>
            <Navigation size={18} /> Show directions
          </button>
          {show && (
            <Notice>
              Live routing is unavailable in preview. Follow the entrance notes
              and landmarks.
            </Notice>
          )}
        </div>
        <div className="card stack">
          <span className="badge">
            <MapPin size={15} /> Your destination
          </span>
          <h2>{entrance?.label}</h2>
          <p>{entrance?.notes || "Look out for the marked entrance."}</p>
          {a.landmarks.map((l) => (
            <div className="nav-row" key={l.id}>
              <Footprints size={18} />
              <span>
                {l.label} {l.notes && <small>{l.notes}</small>}
              </span>
            </div>
          ))}
          {a.photos
            .filter((p) => p.entranceId === entrance?.id)
            .map((p) => (
              <img key={p.id} src={p.src} alt={p.label} className="photo" />
            ))}
          {a.traces.some(
            (t) =>
              t.published && t.entranceId === entrance?.id && t.mode === mode,
          ) && (
            <Notice>
              A reviewed approach trace is available for this entrance.
            </Notice>
          )}
          {onReport && (
            <button className="btn outline" onClick={() => O(!open)}>
              <Flag size={16} /> Report a problem
            </button>
          )}
          {open && (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                onReport({
                  id: uid(),
                  label: form.get("category"),
                  notes: form.get("detail"),
                  status: "OPEN",
                });
                O(false);
                R(true);
              }}
            >
              <Field label="What went wrong?">
                <select name="category">
                  <option>Wrong entrance</option>
                  <option>Landmark has changed</option>
                  <option>Unsafe directions</option>
                  <option>Other</option>
                </select>
              </Field>
              <Field label="Details">
                <textarea name="detail" required />
              </Field>
              <button className="btn primary">Send report</button>
            </form>
          )}
          {reported && <Notice>Report saved in this preview.</Notice>}
        </div>
      </div>
    </main>
  );
}
function Find() {
  const [error, E] = useState("");
  return (
    <>
      <Header />
      <main className="wrap section">
        <form
          className="card stack narrow"
          onSubmit={(e) => {
            e.preventDefault();
            const v = new FormData(e.currentTarget).get("code").trim();
            if (/^NH-[\w-]+$/i.test(v)) go("/a/" + v.toUpperCase());
            else if (v.includes("#/s/"))
              go("/s/" + encodeURIComponent(v.split("#/s/")[1]));
            else E("Enter a NaHere code or paste a guest link.");
          }}
        >
          <h1>Find an address</h1>
          <Field
            label="NaHere code or guest link"
            name="code"
            required
            placeholder="e.g. NH-PH-08"
          />
          <button className="btn primary">
            Find address <ArrowRight size={17} />
          </button>
          {btn("/s/demo", "Open a sample address", "outline")}
          {error && <Notice error>{error}</Notice>}
        </form>
      </main>
    </>
  );
}
function Profile({ profile, save }) {
  const [msg, M] = useState("");
  return (
    <>
      <Title title="Profile" sub="Manage your account details." />
      <form
        className="card stack narrow"
        onSubmit={(e) => {
          e.preventDefault();
          save(Object.fromEntries(new FormData(e.currentTarget)));
          M("Profile saved in this preview.");
        }}
      >
        <Field
          label="Display name"
          name="displayName"
          defaultValue={profile.displayName}
          required
        />
        <Field
          label="Username"
          name="handle"
          defaultValue={profile.handle}
          readOnly
        />
        <Field
          label="Email"
          name="email"
          type="email"
          defaultValue={profile.email}
          readOnly
        />
        <Field label="Role">
          <select name="role" defaultValue={profile.role}>
            <option value="USER">Resident</option>
            <option value="RIDER">Rider</option>
          </select>
        </Field>
        <button className="btn primary">Save profile</button>
        {msg && <Notice>{msg}</Notice>}
        {btn("/login", "Sign out of demo", "outline")}
      </form>
    </>
  );
}
function App() {
  const [path, U] = useState(location.hash.slice(1) || "/");
  const [state, D] = useState(load);
  useEffect(() => {
    const h = () => {
      U(location.hash.slice(1) || "/");
      window.scrollTo(0, 0);
    };
    const sync = () => D(load());
    window.addEventListener("hashchange", h);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("hashchange", h);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const change = (fn) =>
    D((old) => {
      const next = fn(old);
      persist(next);
      return next;
    });
  const update = (next) =>
    change((old) => ({
      ...old,
      addresses: old.addresses.map((a) => (a.id === next.id ? next : a)),
    }));
  const profile = (value) =>
    change((old) => ({ ...old, profile: { ...old.profile, ...value } }));
  const visible = state.addresses.filter((a) => !a.archived);
  const [root, id, action] = path.split("/").slice(1);
  const a = visible.find((a) => a.id === id);
  if (path === "/") return <Landing />;
  if (root === "how") return <How />;
  if (["login", "register"].includes(root))
    return <Auth key={root} type={root} save={profile} />;
  if (root === "find") return <Find />;
  const riderExample = { ...state.inbox[0].address, visibility: "PUBLIC" };
  if (root === "s" || root === "a") {
    const code = id ?? "";
    const shared =
      root === "s"
        ? guestView(state, code)
        : [...visible, riderExample].find(
            (item) =>
              item.visibility === "PUBLIC" &&
              item.code === code &&
              !item.hidden,
          );
    const owned =
      root === "s" && code !== "demo"
        ? visible.find((item) => item.id === shared?.id)
        : null;
    return (
      <>
        <Header />
        <Destination
          key={path}
          a={shared}
          onReport={
            owned
              ? (r) => update({ ...owned, reports: [...owned.reports, r] })
              : null
          }
        />
      </>
    );
  }
  let screen;
  if (root === "app")
    screen = (
      <Dashboard
        profile={state.profile}
        items={visible}
        count={state.inbox.length}
      />
    );
  else if (root === "addresses" && id === "new")
    screen = (
      <Wizard
        save={(body) => {
          const a = newAddress(body);
          change((old) => ({ ...old, addresses: [a, ...old.addresses] }));
          go("/addresses/" + a.id);
        }}
      />
    );
  else if (root === "addresses" && !id)
    screen = (
      <>
        <Title
          title="My addresses"
          sub="Keep the places you share often in one spot."
        >
          {btn(
            "/addresses/new",
            <>
              <Plus size={17} /> Create address
            </>,
          )}
        </Title>
        <AddressCards items={visible} />
      </>
    );
  else if (root === "addresses" && a) {
    const goBack = "/addresses/" + a.id;
    screen =
      action === "edit" ? (
        <Wizard
          existing={a}
          save={(body) => {
            update({ ...body, version: a.version + 1 });
            go(goBack);
          }}
        />
      ) : action === "share" ? (
        <Shares a={a} update={update} />
      ) : labels[action] ? (
        <Manage a={a} type={action} update={update} />
      ) : action === "navigate" ? (
        <Destination
          a={a}
          back={goBack}
          onReport={(r) => update({ ...a, reports: [...a.reports, r] })}
        />
      ) : (
        <AddressOverview a={a} update={update} />
      );
  } else if (root === "profile")
    screen = <Profile profile={state.profile} save={profile} />;
  else if (root === "inbox" || root === "rider") {
    screen = id ? (
      <Destination
        a={state.inbox.find((x) => x.id === id)?.address}
        back={"/" + root}
      />
    ) : (
      <>
        <Title
          title={root === "rider" ? "Rider view" : "Shared with me"}
          sub="Open a shared place and check which gate to use."
        />
        <div className="address-list">
          {state.inbox.map((i) => (
            <a
              className="card address-card"
              href={url("/" + root + "/" + i.id)}
              key={i.id}
            >
              <div className="tile">
                <Navigation />
              </div>
              <div>
                <h3>{i.address.label}</h3>
                <p>{i.address.addressText}</p>
              </div>
              <ArrowUpRight />
            </a>
          ))}
        </div>
      </>
    );
  } else if (root === "admin")
    screen = (
      <>
        <Title
          title="Address moderation"
          sub="Preview the operator hide and restore controls."
        />
        <div className="card stack">
          {visible.map((item) => (
            <div key={item.id} className="nav-row">
              <div>
                <strong>{item.label}</strong>
                <small>{item.hidden ? "Hidden" : "Active"}</small>
              </div>
              <button
                className="btn outline"
                onClick={() => update({ ...item, hidden: !item.hidden })}
              >
                {item.hidden ? "Restore" : "Hide"}
              </button>
            </div>
          ))}
        </div>
      </>
    );
  else
    screen = (
      <Empty title="Page unavailable">{btn("/app", "Back to dashboard")}</Empty>
    );
  return (
    <Frame path={path} profile={state.profile}>
      <React.Fragment key={path}>{screen}</React.Fragment>
    </Frame>
  );
}
createRoot(document.getElementById("root")).render(<App />);

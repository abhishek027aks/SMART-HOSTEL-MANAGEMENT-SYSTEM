import { useEffect, useState } from "react";
import { Camera, CheckCircle2, PenLine, Plus, RefreshCw, ShieldAlert, X } from "lucide-react";
import { apiRequest } from "../services/api.js";

const emptyCamera = { name: "", location: "", type: "IP", streamUrl: "", status: "ACTIVE" };
const emptyEvent = { title: "", description: "", severity: "MEDIUM", cameraId: "" };

export default function SecurityPage({ token, role }) {
  const [cameras, setCameras] = useState([]);
  const [events, setEvents] = useState([]);
  const [camera, setCamera] = useState(emptyCamera);
  const [event, setEvent] = useState(emptyEvent);
  const [editingCameraId, setEditingCameraId] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const canConfigure = ["OWNER", "SYSTEM_ADMIN"].includes(role);

  const load = async () => {
    setLoading(true); setError("");
    try {
      const [cameraResponse, eventResponse] = await Promise.all([apiRequest("/api/security/cameras", { token }), apiRequest("/api/security/events", { token })]);
      setCameras(cameraResponse.data?.items || []); setEvents(eventResponse.data?.items || []);
    } catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, [token]);
  const resetCameraForm = () => { setCamera(emptyCamera); setEditingCameraId(""); };
  const startEditCamera = (record) => {
    setError(""); setEditingCameraId(record._id);
    setCamera({ name: record.name || "", location: record.location || "", type: record.type || "IP", streamUrl: record.streamUrl || "", status: record.status || "ACTIVE" });
  };
  const saveCamera = async (eventObject) => {
    eventObject.preventDefault(); const busyKey = editingCameraId || "camera"; setBusy(busyKey); setError("");
    try {
      await apiRequest(editingCameraId ? `/api/security/cameras/${editingCameraId}` : "/api/security/cameras", { token, method: editingCameraId ? "PATCH" : "POST", body: JSON.stringify(camera) });
      resetCameraForm(); await load();
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(""); }
  };
  const addEvent = async (eventObject) => {
    eventObject.preventDefault(); setBusy("event"); setError("");
    try {
      await apiRequest("/api/security/events", { token, method: "POST", body: JSON.stringify({ ...event, cameraId: event.cameraId || undefined }) });
      setEvent(emptyEvent); await load();
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(""); }
  };
  const resolve = async (id) => {
    setBusy(id); setError("");
    try { await apiRequest(`/api/security/events/${id}/resolve`, { token, method: "POST" }); await load(); }
    catch (requestError) { setError(requestError.message); }
    finally { setBusy(""); }
  };

  return <section className="facility-manager" aria-labelledby="security-heading">
    <div className="facility-heading-row"><div><span className="dashboard-kicker">HOSTEL SECURITY</span><h2 id="security-heading">Cameras & Security Events</h2><p>Live configuration and incident records for this hostel.</p></div><button className="facility-secondary" type="button" onClick={() => void load()} disabled={loading}><RefreshCw size={16} /> Refresh</button></div>
    {error ? <p className="facility-error" role="alert">{error}</p> : null}
    <div className="security-grid">
      <section className="facility-panel"><h3>Cameras</h3>{loading ? <p className="facility-state" role="status">Loading camera configuration...</p> : null}{!loading && !cameras.length ? <p className="facility-empty">No cameras configured.</p> : null}{cameras.map((record) => <article className="security-row" key={record._id}><Camera size={18} aria-hidden="true" /><div><strong>{record.name}</strong><span>{record.location} / {record.type} / {record.status}</span>{record.streamUrl ? <a href={record.streamUrl} target="_blank" rel="noreferrer">Open stream</a> : null}</div>{canConfigure ? <button className="facility-secondary" type="button" onClick={() => startEditCamera(record)} disabled={Boolean(busy)}><PenLine size={15} /> Edit</button> : null}</article>)}</section>
      <section className="facility-panel"><h3>Security events</h3>{loading ? <p className="facility-state" role="status">Loading security events...</p> : null}{!loading && !events.length ? <p className="facility-empty">No security events recorded.</p> : null}{events.map((record) => <article className="security-row" key={record._id}><ShieldAlert size={18} aria-hidden="true" /><div><strong>{record.title}</strong><span>{record.severity} / {record.status}</span><small>{record.cameraId?.name || "No camera linked"}</small></div>{record.status === "OPEN" ? <button className="facility-secondary" type="button" disabled={busy === record._id} onClick={() => void resolve(record._id)}><CheckCircle2 size={15} /> Resolve</button> : null}</article>)}</section>
    </div>
    <div className="security-grid">
      {canConfigure ? <form className="facility-panel facility-form" onSubmit={saveCamera}><div className="facility-form-heading"><div><h3>{editingCameraId ? "Edit camera" : "Add camera"}</h3><p>Use an HTTP(S) stream address. Credentials are never stored or proxied by SHMS.</p></div>{editingCameraId ? <button className="facility-secondary" type="button" onClick={resetCameraForm}><X size={15} /> Cancel</button> : null}</div>{[["name", "Name"], ["location", "Location"], ["streamUrl", "Stream URL (optional)"]].map(([key, label]) => <label className="facility-field" key={key}><span>{label}</span><input required={key !== "streamUrl"} type={key === "streamUrl" ? "url" : "text"} value={camera[key]} onChange={(eventObject) => setCamera({ ...camera, [key]: eventObject.target.value })} /></label>)}<label className="facility-field"><span>Type</span><select value={camera.type} onChange={(eventObject) => setCamera({ ...camera, type: eventObject.target.value })}><option>IP</option><option>CCTV</option><option>WEB</option></select></label><label className="facility-field"><span>Status</span><select value={camera.status} onChange={(eventObject) => setCamera({ ...camera, status: eventObject.target.value })}><option>ACTIVE</option><option>INACTIVE</option><option>MAINTENANCE</option></select></label><button className="facility-submit" disabled={busy === (editingCameraId || "camera")}><Plus size={16} /> Save camera</button></form> : null}
      <form className="facility-panel facility-form" onSubmit={addEvent}><h3>Record event</h3><label className="facility-field"><span>Title</span><input required value={event.title} onChange={(eventObject) => setEvent({ ...event, title: eventObject.target.value })} /></label><label className="facility-field"><span>Description</span><textarea value={event.description} onChange={(eventObject) => setEvent({ ...event, description: eventObject.target.value })} /></label><label className="facility-field"><span>Severity</span><select value={event.severity} onChange={(eventObject) => setEvent({ ...event, severity: eventObject.target.value })}><option>LOW</option><option>MEDIUM</option><option>HIGH</option></select></label><label className="facility-field"><span>Camera</span><select value={event.cameraId} onChange={(eventObject) => setEvent({ ...event, cameraId: eventObject.target.value })}><option value="">No camera</option>{cameras.map((record) => <option key={record._id} value={record._id}>{record.name}</option>)}</select></label><button className="facility-submit" disabled={busy === "event"}><Plus size={16} /> Record event</button></form>
    </div>
  </section>;
}

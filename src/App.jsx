import { useState, useEffect, useRef } from "react";

// ─── Constants ───
const VIEWS = { HOME: "home", SETUP: "setup", ADMIN: "admin", SCORECARD: "scorecard", LEADERBOARD: "leaderboard" };
const GAME_FORMATS = {
  gross: { name: "Lowest Gross Score", desc: "Lowest total strokes wins", team: false },
  net: { name: "Lowest Net Score", desc: "Gross score minus handicap", team: false },
  stableford: { name: "Stableford", desc: "Points based on net score per hole", team: false },
  bestball: { name: "Best Ball (2-Person)", desc: "Best score of partners on each hole", team: true },
  scramble: { name: "Scramble (4-Person)", desc: "Team plays best shot each time", team: true },
  combined: { name: "Combined Score (2-Person)", desc: "Sum of both partners' scores", team: true },
};
const SIDE_GAMES = {
  bbb: { name: "Bingo, Bango, Bongo", desc: "1 pt each: first on green, closest once all on, first putt out", icon: "🎯" },
  ctp: { name: "Closest to the Pin", desc: "Measure distance on Par 3s — closest across all holes wins", icon: "📏" },
};
const BBB_CATS = [
  { key: "bingo", label: "Bingo", desc: "First on green", emoji: "🟢" },
  { key: "bango", label: "Bango", desc: "Closest once all on", emoji: "🎯" },
  { key: "bongo", label: "Bongo", desc: "First to putt out", emoji: "⛳" },
];
const TEES = ["Championship", "Back", "Middle", "Forward", "Junior"];
const TEE_COLORS = { Championship: "#1a1a2e", Back: "#2d5a27", Middle: "#f4f4f4", Forward: "#c9a227", Junior: "#b91c1c" };

const defaultCourse = () => ({
  name: "", tees: TEES.reduce((a, t) => ({
    ...a, [t]: { rating: "", slope: "", holes: Array(18).fill(null).map((_, i) => ({ par: 4, yards: "", handicapIndex: i + 1 })) }
  }), {}),
});

const calcNet = (gross, hcp, slope) => (!hcp || !slope) ? gross : gross - Math.round((hcp * slope) / 113);
const calcStableford = (net, par) => { const d = net - par; return d <= -3 ? 5 : d === -2 ? 4 : d === -1 ? 3 : d === 0 ? 2 : d === 1 ? 1 : 0; };
const getScoreName = (s, p) => { const d = s - p; return d <= -3 ? "Alb" : d === -2 ? "Eagle" : d === -1 ? "Birdie" : d === 0 ? "Par" : d === 1 ? "Bogey" : d === 2 ? "Dbl" : `+${d}`; };
const getScoreColor = (s, p) => { if (!s) return "transparent"; const d = s - p; return d <= -2 ? "#f59e0b" : d === -1 ? "#22c55e" : d === 0 ? "transparent" : d === 1 ? "#ef4444" : "#991b1b"; };

const Storage = {
  async getShared(k) {
    try {
      const v = localStorage.getItem(k);
      return v ? JSON.parse(v) : null;
    } catch { return null; }
  },
  async setShared(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (e) { console.error(e); }
  },
};

// ─── Small Components ───
function ScoreInput({ value, onChange, par }) {
  const c = getScoreColor(value, par);
  return (
    <select value={value || ""} onChange={e => onChange(e.target.value ? parseInt(e.target.value) : null)}
      style={{ width: 44, height: 44, borderRadius: "50%", border: `2px solid ${c === "transparent" ? "var(--border)" : c}`,
        background: c === "transparent" ? "var(--bg-card)" : c + "22", color: "var(--text)", textAlign: "center",
        fontSize: 15, fontWeight: 700, fontFamily: "var(--ff-body)", cursor: "pointer", appearance: "none", WebkitAppearance: "none", paddingLeft: 12 }}>
      <option value="">-</option>
      {[1,2,3,4,5,6,7,8,9,10,11,12].map(n => <option key={n} value={n}>{n}</option>)}
    </select>
  );
}
function Tab({ active, onClick, children }) {
  return <button onClick={onClick} style={{ padding: "10px 16px", border: "none", borderBottom: active ? "3px solid var(--accent)" : "3px solid transparent", background: "transparent", color: active ? "var(--accent)" : "var(--text-muted)", cursor: "pointer", fontFamily: "var(--ff-body)", fontSize: 13, fontWeight: active ? 700 : 500, transition: "all 0.2s" }}>{children}</button>;
}
function Card({ children, style: s }) {
  return <div style={{ background: "var(--bg-card)", borderRadius: 12, padding: 20, border: "1px solid var(--border)", marginBottom: 16, ...s }}>{children}</div>;
}

// ─── CSS Vars ───
const cssVars = { "--bg": "#0c1a0c", "--bg-card": "#132613", "--bg-hover": "#1a3a1a", "--text": "#e8f0e8", "--text-muted": "#7a9a7a", "--accent": "#4ade80", "--accent-dim": "#22633a", "--border": "#2a4a2a", "--danger": "#ef4444", "--gold": "#f59e0b", "--ff-display": "'Playfair Display', Georgia, serif", "--ff-body": "'DM Sans', 'Segoe UI', sans-serif" };
const fontLink = <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;600;700;900&family=DM+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />;

// ─── Main App ───
export default function GolfTournament() {
  const [view, setView] = useState(VIEWS.HOME);
  const [tournament, setTournament] = useState(null);
  const [course, setCourse] = useState(defaultCourse());
  const [players, setPlayers] = useState([]);
  const [scores, setScores] = useState({});
  const [bbbData, setBbbData] = useState({});
  const [ctpData, setCtpData] = useState({});
  const [currentPlayer, setCurrentPlayer] = useState(null);
  const [setupStep, setSetupStep] = useState(0);
  const [selectedTee, setSelectedTee] = useState("Middle");
  const [loading, setLoading] = useState(true);
  const [teams, setTeams] = useState([]);
  const [editingHoleRange, setEditingHoleRange] = useState("front");
  const [lbTab, setLbTab] = useState("main");
  const [scTab, setScTab] = useState("strokes");
  const pollRef = useRef(null);

  // ─── Preloaded Tournament Data ───
  const PRELOADED_TOURNAMENT = { name: "Good Friday Classic Invitational", format: "gross", sideGames: ["ctp"] };
  const PRELOADED_COURSE = {
    name: "Tracy Golf and Country Club",
    tees: {
      ...TEES.reduce((a, t) => ({ ...a, [t]: { rating: "", slope: "", holes: Array(18).fill(null).map((_, i) => ({ par: 4, yards: "", handicapIndex: i + 1 })) } }), {}),
      Middle: {
        rating: 70.3, slope: 124,
        holes: [
          { par: 4, yards: 414, handicapIndex: 1 },
          { par: 4, yards: 314, handicapIndex: 3 },
          { par: 4, yards: 285, handicapIndex: 5 },
          { par: 3, yards: 181, handicapIndex: 7 },
          { par: 5, yards: 496, handicapIndex: 9 },
          { par: 3, yards: 151, handicapIndex: 11 },
          { par: 4, yards: 386, handicapIndex: 13 },
          { par: 5, yards: 486, handicapIndex: 15 },
          { par: 4, yards: 418, handicapIndex: 17 },
          { par: 4, yards: 333, handicapIndex: 2 },
          { par: 3, yards: 133, handicapIndex: 4 },
          { par: 4, yards: 370, handicapIndex: 6 },
          { par: 3, yards: 144, handicapIndex: 8 },
          { par: 5, yards: 524, handicapIndex: 10 },
          { par: 4, yards: 437, handicapIndex: 12 },
          { par: 4, yards: 305, handicapIndex: 14 },
          { par: 4, yards: 330, handicapIndex: 16 },
          { par: 5, yards: 505, handicapIndex: 18 },
        ],
      },
    },
  };
  const PRELOADED_PLAYERS = [
    { id: "p_matt_f", name: "Matt F.", handicap: null, tee: "Middle", group: 1 },
    { id: "p_jesus_f", name: "Jesus F.", handicap: null, tee: "Middle", group: 1 },
    { id: "p_daniel_v", name: "Daniel V.", handicap: null, tee: "Middle", group: 1 },
    { id: "p_pablo_r", name: "Pablo R.", handicap: null, tee: "Middle", group: 1 },
    { id: "p_jared_l", name: "Jared L.", handicap: null, tee: "Middle", group: 2 },
    { id: "p_james_p", name: "James P.", handicap: null, tee: "Middle", group: 2 },
    { id: "p_ryan_p", name: "Ryan P.", handicap: null, tee: "Middle", group: 2 },
    { id: "p_rex_m", name: "Rex M.", handicap: null, tee: "Middle", group: 2 },
    { id: "p_mario_a", name: "Mario A.", handicap: null, tee: "Middle", group: 3 },
    { id: "p_guest", name: "Guest", handicap: null, tee: "Middle", group: 3 },
    { id: "p_donnie_w", name: "Donnie W.", handicap: null, tee: "Middle", group: 3 },
    { id: "p_alfredo_g", name: "Alfredo G.", handicap: null, tee: "Middle", group: 3 },
    { id: "p_rafael_c", name: "Rafael C.", handicap: null, tee: "Middle", group: 4 },
    { id: "p_jd", name: "JD", handicap: null, tee: "Middle", group: 4 },
    { id: "p_brett_w", name: "Brett W.", handicap: null, tee: "Middle", group: 4 },
    { id: "p_miguel_v", name: "Miguel V.", handicap: null, tee: "Middle", group: 4 },
  ];

  useEffect(() => {
    (async () => {
      const t = await Storage.getShared("tournament:active");
      if (t) {
        setTournament(t);
        const c = await Storage.getShared("tournament:course"); if (c) setCourse(c);
        const p = await Storage.getShared("tournament:players"); if (p) setPlayers(p);
        const s = await Storage.getShared("tournament:scores"); if (s) setScores(s);
        const tm = await Storage.getShared("tournament:teams"); if (tm) setTeams(tm);
        const b = await Storage.getShared("tournament:bbb"); if (b) setBbbData(b);
        const ct = await Storage.getShared("tournament:ctp"); if (ct) setCtpData(ct);
      } else {
        // Auto-load preloaded tournament
        setTournament(PRELOADED_TOURNAMENT);
        setCourse(PRELOADED_COURSE);
        setPlayers(PRELOADED_PLAYERS);
        setSelectedTee("Middle");
        await Storage.setShared("tournament:active", PRELOADED_TOURNAMENT);
        await Storage.setShared("tournament:course", PRELOADED_COURSE);
        await Storage.setShared("tournament:players", PRELOADED_PLAYERS);
        await Storage.setShared("tournament:teams", []);
        await Storage.setShared("tournament:scores", {});
        await Storage.setShared("tournament:bbb", {});
        await Storage.setShared("tournament:ctp", {});
      }
      setLoading(false);
    })();
  }, []);

  useEffect(() => {
    if (view === VIEWS.LEADERBOARD || view === VIEWS.ADMIN) {
      const poll = async () => {
        const s = await Storage.getShared("tournament:scores"); if (s) setScores(s);
        const p = await Storage.getShared("tournament:players"); if (p) setPlayers(p);
        const b = await Storage.getShared("tournament:bbb"); if (b) setBbbData(b);
        const ct = await Storage.getShared("tournament:ctp"); if (ct) setCtpData(ct);
      };
      pollRef.current = setInterval(poll, 5000);
      return () => clearInterval(pollRef.current);
    }
  }, [view]);

  const saveTournament = async (t, c, p, tm) => {
    await Storage.setShared("tournament:active", t); await Storage.setShared("tournament:course", c);
    await Storage.setShared("tournament:players", p); await Storage.setShared("tournament:teams", tm || []);
    await Storage.setShared("tournament:scores", {}); await Storage.setShared("tournament:bbb", {});
    await Storage.setShared("tournament:ctp", {});
  };
  const saveScores = async (ns) => { setScores(ns); await Storage.setShared("tournament:scores", ns); };
  const saveBbb = async (nb) => { setBbbData(nb); await Storage.setShared("tournament:bbb", nb); };
  const saveCtp = async (nc) => { setCtpData(nc); await Storage.setShared("tournament:ctp", nc); };

  const sideGames = tournament?.sideGames || [];
  const hasBBB = sideGames.includes("bbb");
  const hasCTP = sideGames.includes("ctp");
  const courseHoles = course.tees[selectedTee]?.holes || Array(18).fill({ par: 4 });

  const getPlayerTotal = (pid, thru = 18) => {
    const ps = scores[pid]; if (!ps) return { gross: 0, holes: 0 };
    let gross = 0, holes = 0;
    for (let i = 0; i < thru; i++) { if (ps[i] != null) { gross += ps[i]; holes++; } }
    return { gross, holes };
  };
  const getCoursePar = (thru = 18) => {
    const t = course.tees[selectedTee]; if (!t) return 72;
    return t.holes.slice(0, thru).reduce((s, h) => s + (h?.par || 4), 0);
  };
  const getPlayerNet = (pid) => {
    const pl = players.find(p => p.id === pid);
    return calcNet(getPlayerTotal(pid).gross, pl?.handicap, (course.tees[selectedTee]?.slope || 113));
  };
  const getBBBPoints = (pid) => {
    let pts = 0;
    for (let i = 0; i < 18; i++) {
      const hd = bbbData[i]; if (!hd) continue;
      if (hd.bingo === pid) pts++; if (hd.bango === pid) pts++; if (hd.bongo === pid) pts++;
    }
    return pts;
  };
  const getBBBLeaderboard = () => {
    const map = {};
    players.forEach(p => { map[p.id] = { id: p.id, name: p.name, bingo: 0, bango: 0, bongo: 0, total: 0 }; });
    for (let i = 0; i < 18; i++) {
      const hd = bbbData[i]; if (!hd) continue;
      if (hd.bingo && map[hd.bingo]) map[hd.bingo].bingo++;
      if (hd.bango && map[hd.bango]) map[hd.bango].bango++;
      if (hd.bongo && map[hd.bongo]) map[hd.bongo].bongo++;
    }
    Object.values(map).forEach(e => { e.total = e.bingo + e.bango + e.bongo; });
    return Object.values(map).sort((a, b) => b.total - a.total);
  };
  const getCTPLeaderboard = () => {
    const entries = [];
    Object.entries(ctpData).forEach(([pid, hmap]) => {
      Object.entries(hmap).forEach(([hi, dist]) => {
        if (dist != null && dist > 0) {
          const pl = players.find(p => p.id === pid);
          entries.push({ playerId: pid, name: pl?.name || "?", hole: parseInt(hi) + 1, distance: parseFloat(dist) });
        }
      });
    });
    entries.sort((a, b) => a.distance - b.distance);
    return entries;
  };
  const getLeaderboard = () => {
    const fmt = tournament?.format || "gross";
    let entries = [];
    if (GAME_FORMATS[fmt]?.team) {
      teams.forEach(team => {
        const ms = team.members.map(id => ({ id, ...getPlayerTotal(id), net: getPlayerNet(id), player: players.find(p => p.id === id) }));
        const th = ms.length ? Math.min(...ms.map(m => m.holes)) : 0;
        let sc = 0;
        if (fmt === "bestball") { for (let i = 0; i < 18; i++) { const hs = ms.map(m => scores[m.id]?.[i]).filter(s => s != null); if (hs.length) sc += Math.min(...hs); } }
        else if (fmt === "combined") { sc = ms.reduce((s, m) => s + m.gross, 0); }
        else if (fmt === "scramble") { sc = ms[0]?.gross || 0; }
        entries.push({ name: team.name, score: sc, holes: th, members: ms, isTeam: true });
      });
    } else {
      players.forEach(p => {
        const { gross, holes } = getPlayerTotal(p.id);
        const net = getPlayerNet(p.id);
        let sc = gross;
        if (fmt === "net") sc = net;
        else if (fmt === "stableford") {
          let pts = 0; const tee = course.tees[selectedTee];
          for (let i = 0; i < 18; i++) {
            if (scores[p.id]?.[i] != null) {
              const hcp = p.handicap ? Math.round((p.handicap * (tee?.slope || 113)) / 113) : 0;
              const strk = (tee?.holes[i]?.handicapIndex || 99) <= hcp ? 1 : 0;
              pts += calcStableford(scores[p.id][i] - strk, tee?.holes[i]?.par || 4);
            }
          }
          sc = pts;
        }
        entries.push({ name: p.name, score: sc, gross, net, holes, id: p.id, handicap: p.handicap, group: p.group, bbbPts: hasBBB ? getBBBPoints(p.id) : 0 });
      });
    }
    entries.sort((a, b) => (fmt === "stableford") ? b.score - a.score : a.score - b.score);
    return entries;
  };

  const resetTournament = async () => {
    for (const k of ["tournament:active", "tournament:course", "tournament:players", "tournament:scores", "tournament:teams", "tournament:bbb", "tournament:ctp"]) await Storage.setShared(k, null);
    setTournament(null); setCourse(defaultCourse()); setPlayers([]); setScores({}); setTeams([]); setBbbData({}); setCtpData({}); setView(VIEWS.HOME);
  };
  function finishSetup() {
    const vp = players.filter(p => p.name); setPlayers(vp);
    saveTournament(tournament, course, vp, teams); setView(VIEWS.HOME);
  }

  if (loading) return (
    <div style={{ ...cssVars, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg)", color: "var(--text)", fontFamily: "var(--ff-body)" }}>
      {fontLink}<div style={{ textAlign: "center" }}><div style={{ fontSize: 48, marginBottom: 16 }}>⛳</div><p style={{ fontFamily: "var(--ff-display)", fontSize: 18 }}>Loading...</p></div>
    </div>
  );

  const shell = (children) => (
    <div style={{ ...cssVars, minHeight: "100vh", background: "var(--bg)", color: "var(--text)", fontFamily: "var(--ff-body)" }}>
      {fontLink}
      <header style={{ background: "var(--bg-card)", borderBottom: "1px solid var(--border)", padding: "12px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", position: "sticky", top: 0, zIndex: 50, flexWrap: "wrap", gap: 8 }}>
        <button onClick={() => setView(VIEWS.HOME)} style={{ background: "none", border: "none", color: "var(--accent)", cursor: "pointer", fontFamily: "var(--ff-display)", fontSize: 18, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
          ⛳ <span style={{ background: "linear-gradient(135deg, #4ade80, #86efac)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>Tournament HQ</span>
        </button>
        <div style={{ display: "flex", gap: 4 }}>
          {[["Scores", VIEWS.SCORECARD], ["Board", VIEWS.LEADERBOARD], ["Admin", VIEWS.ADMIN]].map(([l, v]) => (
            <button key={v} onClick={() => setView(v)} style={{ background: view === v ? "var(--accent-dim)" : "transparent", color: view === v ? "var(--accent)" : "var(--text-muted)", border: "none", borderRadius: 8, padding: "6px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "var(--ff-body)" }}>{l}</button>
          ))}
        </div>
      </header>
      <div style={{ maxWidth: 920, margin: "0 auto", padding: "20px 14px" }}>{children}</div>
    </div>
  );

  // ═══════════════════════ HOME ═══════════════════════
  if (view === VIEWS.HOME) return (
    <div style={{ ...cssVars, minHeight: "100vh", background: "var(--bg)", color: "var(--text)", fontFamily: "var(--ff-body)" }}>
      {fontLink}
      <div style={{ maxWidth: 600, margin: "0 auto", padding: "60px 20px", textAlign: "center" }}>
        <div style={{ marginBottom: 48 }}>
          <div style={{ fontSize: 72, marginBottom: 8, filter: "drop-shadow(0 0 20px #4ade8044)" }}>⛳</div>
          <h1 style={{ fontFamily: "var(--ff-display)", fontSize: 42, fontWeight: 900, margin: 0, background: "linear-gradient(135deg, #4ade80, #86efac)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>Tournament HQ</h1>
          <p style={{ color: "var(--text-muted)", fontSize: 15, marginTop: 8, letterSpacing: "0.08em", textTransform: "uppercase" }}>Live Scoring & Leaderboards</p>
        </div>
        {tournament ? (
          <Card>
            <p style={{ color: "var(--text-muted)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.1em", margin: "0 0 4px" }}>Active Tournament</p>
            <h2 style={{ fontFamily: "var(--ff-display)", fontSize: 26, margin: "0 0 4px" }}>{tournament.name}</h2>
            <p style={{ color: "var(--accent)", margin: "0 0 4px", fontSize: 14 }}>{GAME_FORMATS[tournament.format]?.name}</p>
            {sideGames.length > 0 && <p style={{ color: "var(--gold)", margin: "0 0 8px", fontSize: 13 }}>+ {sideGames.map(sg => SIDE_GAMES[sg]?.name).join(" + ")}</p>}
            <p style={{ color: "var(--text-muted)", fontSize: 14, margin: "0 0 24px" }}>{course.name} &middot; {players.length} players</p>
            <div style={{ display: "grid", gap: 12 }}>
              <button onClick={() => setView(VIEWS.SCORECARD)} style={btnStyle("#4ade80", "#0c1a0c")}>Enter Scores</button>
              <button onClick={() => setView(VIEWS.LEADERBOARD)} style={btnStyle("transparent", "#4ade80", true)}>View Leaderboard</button>
              <button onClick={() => setView(VIEWS.ADMIN)} style={{ ...btnStyle("transparent", "var(--text-muted)", true), fontSize: 13 }}>Admin Panel</button>
            </div>
          </Card>
        ) : (
          <div>
            <p style={{ color: "var(--text-muted)", marginBottom: 32, lineHeight: 1.6 }}>Set up your golf tournament with custom courses, multiple game formats, side games, and real-time scoring for up to 20 players.</p>
            <button onClick={() => { setView(VIEWS.SETUP); setSetupStep(0); }} style={btnStyle("#4ade80", "#0c1a0c")}>Create New Tournament</button>
          </div>
        )}
      </div>
    </div>
  );

  // ═══════════════════════ SETUP ═══════════════════════
  if (view === VIEWS.SETUP) {
    const steps = ["Tournament", "Course", "Players"];
    if (GAME_FORMATS[tournament?.format]?.team) steps.push("Teams");
    return (
      <div style={{ ...cssVars, minHeight: "100vh", background: "var(--bg)", color: "var(--text)", fontFamily: "var(--ff-body)" }}>
        {fontLink}
        <div style={{ maxWidth: 700, margin: "0 auto", padding: "32px 20px" }}>
          <button onClick={() => setupStep === 0 ? setView(VIEWS.HOME) : setSetupStep(s => s - 1)} style={{ background: "none", border: "none", color: "var(--accent)", cursor: "pointer", fontFamily: "var(--ff-body)", fontSize: 14, marginBottom: 24 }}>← Back</button>
          <div style={{ display: "flex", gap: 8, marginBottom: 32 }}>
            {steps.map((s, i) => (
              <div key={s} style={{ flex: 1 }}>
                <div style={{ height: 4, borderRadius: 2, background: i <= setupStep ? "var(--accent)" : "var(--border)", transition: "all 0.3s" }} />
                <p style={{ fontSize: 11, color: i <= setupStep ? "var(--accent)" : "var(--text-muted)", marginTop: 6, textTransform: "uppercase", letterSpacing: "0.05em" }}>{s}</p>
              </div>
            ))}
          </div>

          {setupStep === 0 && (
            <div>
              <h2 style={{ fontFamily: "var(--ff-display)", fontSize: 28, marginBottom: 24 }}>Tournament Details</h2>
              <label style={labelStyle}>Tournament Name</label>
              <input value={tournament?.name || ""} onChange={e => setTournament(t => ({ ...t, name: e.target.value }))} placeholder="Saturday Invitational" style={inputStyle} />
              <label style={{ ...labelStyle, marginTop: 20 }}>Main Game Format</label>
              <div style={{ display: "grid", gap: 10, marginBottom: 24 }}>
                {Object.entries(GAME_FORMATS).map(([key, f]) => (
                  <button key={key} onClick={() => setTournament(t => ({ ...t, format: key }))}
                    style={{ background: tournament?.format === key ? "var(--accent-dim)" : "var(--bg-card)", border: `2px solid ${tournament?.format === key ? "var(--accent)" : "var(--border)"}`, borderRadius: 12, padding: "14px 18px", textAlign: "left", cursor: "pointer", color: "var(--text)", transition: "all 0.2s" }}>
                    <div style={{ fontWeight: 600, fontSize: 15 }}>{f.name}</div>
                    <div style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 2 }}>{f.desc}</div>
                  </button>
                ))}
              </div>
              <label style={labelStyle}>Side Games <span style={{ fontWeight: 400, textTransform: "none" }}>(optional — combine with main format)</span></label>
              <div style={{ display: "grid", gap: 10, marginBottom: 24 }}>
                {Object.entries(SIDE_GAMES).map(([key, sg]) => {
                  const active = (tournament?.sideGames || []).includes(key);
                  return (
                    <button key={key} onClick={() => setTournament(t => { const cur = t?.sideGames || []; return { ...t, sideGames: active ? cur.filter(s => s !== key) : [...cur, key] }; })}
                      style={{ background: active ? "#3b2a0a" : "var(--bg-card)", border: `2px solid ${active ? "var(--gold)" : "var(--border)"}`, borderRadius: 12, padding: "14px 18px", textAlign: "left", cursor: "pointer", color: "var(--text)", transition: "all 0.2s" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontSize: 20 }}>{sg.icon}</span>
                        <div><div style={{ fontWeight: 600, fontSize: 15, color: active ? "var(--gold)" : "var(--text)" }}>{sg.name}</div><div style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 2 }}>{sg.desc}</div></div>
                        {active && <span style={{ marginLeft: "auto", color: "var(--gold)", fontWeight: 700, fontSize: 18 }}>✓</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
              <button onClick={() => setSetupStep(1)} disabled={!tournament?.name || !tournament?.format} style={{ ...btnStyle("#4ade80", "#0c1a0c"), width: "100%", opacity: (!tournament?.name || !tournament?.format) ? 0.4 : 1 }}>Next: Course Setup →</button>
            </div>
          )}

          {setupStep === 1 && (
            <div>
              <h2 style={{ fontFamily: "var(--ff-display)", fontSize: 28, marginBottom: 24 }}>Course Setup</h2>
              <label style={labelStyle}>Course Name</label>
              <input value={course.name} onChange={e => setCourse(c => ({ ...c, name: e.target.value }))} placeholder="Pebble Beach" style={inputStyle} />
              <label style={{ ...labelStyle, marginTop: 20 }}>Select Tee</label>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
                {TEES.map(t => (
                  <button key={t} onClick={() => setSelectedTee(t)} style={{ padding: "8px 16px", borderRadius: 20, border: `2px solid ${selectedTee === t ? "var(--accent)" : "var(--border)"}`, background: selectedTee === t ? "var(--accent-dim)" : "var(--bg-card)", color: "var(--text)", cursor: "pointer", fontSize: 13, fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ width: 10, height: 10, borderRadius: "50%", background: TEE_COLORS[t], border: "1px solid var(--border)" }} />{t}
                  </button>
                ))}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 16 }}>
                <div><label style={labelStyle}>Course Rating</label><input type="number" step="0.1" value={course.tees[selectedTee]?.rating || ""} style={inputStyle} onChange={e => setCourse(c => ({ ...c, tees: { ...c.tees, [selectedTee]: { ...c.tees[selectedTee], rating: parseFloat(e.target.value) || "" } } }))} /></div>
                <div><label style={labelStyle}>Slope Rating</label><input type="number" value={course.tees[selectedTee]?.slope || ""} style={inputStyle} onChange={e => setCourse(c => ({ ...c, tees: { ...c.tees, [selectedTee]: { ...c.tees[selectedTee], slope: parseInt(e.target.value) || "" } } }))} /></div>
              </div>
              <h3 style={{ fontFamily: "var(--ff-display)", fontSize: 18, margin: "24px 0 12px" }}>Hole Details</h3>
              {hasCTP && <p style={{ color: "var(--gold)", fontSize: 12, margin: "-8px 0 12px" }}>📏 Par 3 holes will have Closest to the Pin enabled</p>}
              <div style={{ overflowX: "auto", borderRadius: 12, border: "1px solid var(--border)" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead><tr style={{ background: "var(--bg-hover)" }}><th style={thStyle}>Hole</th><th style={thStyle}>Par</th><th style={thStyle}>Yards</th><th style={thStyle}>HCP</th></tr></thead>
                  <tbody>
                    {course.tees[selectedTee]?.holes.map((h, i) => (
                      <tr key={i} style={{ borderBottom: i === 8 ? "3px solid var(--accent-dim)" : "1px solid var(--border)", background: (hasCTP && h.par === 3) ? "#3b2a0a22" : "transparent" }}>
                        <td style={{ ...tdStyle, fontWeight: 700, color: "var(--accent)" }}>{i + 1} {hasCTP && h.par === 3 && <span style={{ fontSize: 10 }}>📏</span>}</td>
                        <td style={tdStyle}><select value={h.par} style={{ ...miniInput, width: 54 }} onChange={e => { const holes = [...course.tees[selectedTee].holes]; holes[i] = { ...holes[i], par: parseInt(e.target.value) }; setCourse(c => ({ ...c, tees: { ...c.tees, [selectedTee]: { ...c.tees[selectedTee], holes } } })); }}>{[3,4,5].map(p => <option key={p} value={p}>{p}</option>)}</select></td>
                        <td style={tdStyle}><input type="number" value={h.yards || ""} placeholder="---" style={{ ...miniInput, width: 64 }} onChange={e => { const holes = [...course.tees[selectedTee].holes]; holes[i] = { ...holes[i], yards: parseInt(e.target.value) || "" }; setCourse(c => ({ ...c, tees: { ...c.tees, [selectedTee]: { ...c.tees[selectedTee], holes } } })); }} /></td>
                        <td style={tdStyle}><input type="number" min="1" max="18" value={h.handicapIndex} style={{ ...miniInput, width: 48 }} onChange={e => { const holes = [...course.tees[selectedTee].holes]; holes[i] = { ...holes[i], handicapIndex: parseInt(e.target.value) || 1 }; setCourse(c => ({ ...c, tees: { ...c.tees, [selectedTee]: { ...c.tees[selectedTee], holes } } })); }} /></td>
                      </tr>
                    ))}
                    <tr style={{ background: "var(--bg-hover)", fontWeight: 700 }}>
                      <td style={tdStyle}>Total</td><td style={tdStyle}>{course.tees[selectedTee]?.holes.reduce((s, h) => s + h.par, 0)}</td>
                      <td style={tdStyle}>{course.tees[selectedTee]?.holes.reduce((s, h) => s + (h.yards || 0), 0) || "-"}</td><td style={tdStyle}></td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <button onClick={() => setSetupStep(2)} disabled={!course.name} style={{ ...btnStyle("#4ade80", "#0c1a0c"), marginTop: 24, width: "100%", opacity: !course.name ? 0.4 : 1 }}>Next: Add Players →</button>
            </div>
          )}

          {setupStep === 2 && (
            <div>
              <h2 style={{ fontFamily: "var(--ff-display)", fontSize: 28, marginBottom: 8 }}>Players ({players.length}/20)</h2>
              <p style={{ color: "var(--text-muted)", marginBottom: 24, fontSize: 14 }}>Add up to 20 players.</p>
              {players.map((p, i) => (
                <div key={p.id} style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "center" }}>
                  <span style={{ width: 24, textAlign: "center", fontSize: 12, color: "var(--text-muted)", fontWeight: 700 }}>{i + 1}</span>
                  <input value={p.name} placeholder="Name" style={{ ...inputStyle, flex: 1, marginBottom: 0 }} onChange={e => { const np = [...players]; np[i] = { ...np[i], name: e.target.value }; setPlayers(np); }} />
                  <input type="number" value={p.handicap || ""} placeholder="HCP" style={{ ...inputStyle, width: 65, marginBottom: 0 }} onChange={e => { const np = [...players]; np[i] = { ...np[i], handicap: parseFloat(e.target.value) || null }; setPlayers(np); }} />
                  <select value={p.tee || selectedTee} style={{ ...inputStyle, width: 95, marginBottom: 0 }} onChange={e => { const np = [...players]; np[i] = { ...np[i], tee: e.target.value }; setPlayers(np); }}>{TEES.map(t => <option key={t} value={t}>{t}</option>)}</select>
                  <button onClick={() => setPlayers(ps => ps.filter((_, j) => j !== i))} style={{ background: "none", border: "none", color: "var(--danger)", cursor: "pointer", fontSize: 18, padding: 4 }}>×</button>
                </div>
              ))}
              {players.length < 20 && <button onClick={() => setPlayers(ps => [...ps, { id: `p${Date.now()}`, name: "", handicap: null, tee: selectedTee }])} style={{ ...btnStyle("var(--bg-card)", "var(--accent)", true), width: "100%", marginTop: 8 }}>+ Add Player</button>}
              <button onClick={() => GAME_FORMATS[tournament.format]?.team ? setSetupStep(3) : finishSetup()} disabled={players.filter(p => p.name).length < 2}
                style={{ ...btnStyle("#4ade80", "#0c1a0c"), marginTop: 24, width: "100%", opacity: players.filter(p => p.name).length < 2 ? 0.4 : 1 }}>
                {GAME_FORMATS[tournament.format]?.team ? "Next: Teams →" : "Start Tournament"}
              </button>
            </div>
          )}

          {setupStep === 3 && (
            <div>
              <h2 style={{ fontFamily: "var(--ff-display)", fontSize: 28, marginBottom: 8 }}>Team Setup</h2>
              {teams.map((team, ti) => (
                <Card key={ti}>
                  <input value={team.name} placeholder={`Team ${ti + 1}`} style={{ ...inputStyle, fontWeight: 700 }} onChange={e => { const t = [...teams]; t[ti] = { ...t[ti], name: e.target.value }; setTeams(t); }} />
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {players.filter(p => p.name).map(p => {
                      const inTeam = team.members.includes(p.id);
                      return <button key={p.id} onClick={() => { const t = [...teams]; if (inTeam) { t[ti] = { ...t[ti], members: t[ti].members.filter(m => m !== p.id) }; } else { t.forEach((tm, j) => { if (j !== ti) tm.members = tm.members.filter(m => m !== p.id); }); t[ti] = { ...t[ti], members: [...t[ti].members, p.id] }; } setTeams(t); }}
                        style={{ padding: "6px 14px", borderRadius: 20, fontSize: 13, cursor: "pointer", background: inTeam ? "var(--accent-dim)" : "var(--bg)", border: `1px solid ${inTeam ? "var(--accent)" : "var(--border)"}`, color: inTeam ? "var(--accent)" : "var(--text-muted)" }}>{p.name}</button>;
                    })}
                  </div>
                  <button onClick={() => setTeams(ts => ts.filter((_, i) => i !== ti))} style={{ background: "none", border: "none", color: "var(--danger)", cursor: "pointer", fontSize: 12, marginTop: 8 }}>Remove Team</button>
                </Card>
              ))}
              <button onClick={() => setTeams(ts => [...ts, { name: `Team ${ts.length + 1}`, members: [] }])} style={{ ...btnStyle("var(--bg-card)", "var(--accent)", true), width: "100%", marginTop: 8 }}>+ Add Team</button>
              <button onClick={finishSetup} style={{ ...btnStyle("#4ade80", "#0c1a0c"), marginTop: 24, width: "100%" }}>Start Tournament</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ═══════════════════════ SCORECARD ═══════════════════════
  if (view === VIEWS.SCORECARD) {
    if (!currentPlayer) {
      // Group players by their group number
      const groups = {};
      players.forEach(p => {
        const g = p.group || 0;
        if (!groups[g]) groups[g] = [];
        groups[g].push(p);
      });
      const groupNums = Object.keys(groups).sort((a, b) => a - b);

      return shell(
        <div>
          <h2 style={{ fontFamily: "var(--ff-display)", fontSize: 28, marginBottom: 8 }}>Enter Scores</h2>
          <p style={{ color: "var(--text-muted)", marginBottom: 24, fontSize: 14 }}>Find your group and tap your name.</p>
          {groupNums.map(gn => (
            <div key={gn}>
              {gn > 0 && <h3 style={{ fontFamily: "var(--ff-display)", fontSize: 16, color: "var(--accent)", margin: "20px 0 10px", display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ background: "var(--accent-dim)", borderRadius: 8, padding: "4px 10px", fontSize: 12, fontWeight: 700 }}>Group {gn}</span>
              </h3>}
              <div style={{ display: "grid", gap: 8, marginBottom: 8 }}>
                {groups[gn].map(p => {
                  const { gross, holes } = getPlayerTotal(p.id);
                  return (
                    <button key={p.id} onClick={() => { setCurrentPlayer(p); setScTab("strokes"); }}
                      style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 12, padding: "16px 20px", textAlign: "left", cursor: "pointer", color: "var(--text)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 16 }}>{p.name}</div>
                        <div style={{ fontSize: 13, color: "var(--text-muted)" }}>{p.tee || selectedTee} tees</div>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <div style={{ fontSize: 24, fontWeight: 700, fontFamily: "var(--ff-display)", color: holes > 0 ? "var(--accent)" : "var(--text-muted)" }}>
                          {holes > 0 ? ((gross - getCoursePar(holes) >= 0 ? "+" : "") + (gross - getCoursePar(holes))) : "-"}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Thru {holes}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      );
    }

    const playerTee = currentPlayer.tee || selectedTee;
    const holes = course.tees[playerTee]?.holes || course.tees[selectedTee]?.holes || Array(18).fill({ par: 4 });
    const playerScores = scores[currentPlayer.id] || {};
    const { gross, holes: thruHoles } = getPlayerTotal(currentPlayer.id);
    const parThru = holes.slice(0, 18).reduce((s, h, i) => s + (playerScores[i] != null ? h.par : 0), 0);
    const front = [0,1,2,3,4,5,6,7,8], back = [9,10,11,12,13,14,15,16,17];
    const dispHoles = editingHoleRange === "front" ? front : back;

    return shell(
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div>
            <button onClick={() => setCurrentPlayer(null)} style={{ background: "none", border: "none", color: "var(--accent)", cursor: "pointer", fontFamily: "var(--ff-body)", fontSize: 13, padding: 0, marginBottom: 4 }}>← All Players</button>
            <h2 style={{ fontFamily: "var(--ff-display)", fontSize: 22, margin: 0 }}>{currentPlayer.name}</h2>
            <p style={{ color: "var(--text-muted)", fontSize: 12, margin: "2px 0 0" }}>{playerTee} tees</p>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 34, fontWeight: 900, fontFamily: "var(--ff-display)", color: "var(--accent)" }}>
              {thruHoles > 0 ? ((gross - parThru >= 0 ? "+" : "") + (gross - parThru)) : "E"}
            </div>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{gross} ({thruHoles}/18){hasBBB && <span style={{ color: "var(--gold)", marginLeft: 8 }}>BBB: {getBBBPoints(currentPlayer.id)}</span>}</div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 0, borderBottom: "1px solid var(--border)", marginBottom: 16, flexWrap: "wrap" }}>
          <Tab active={scTab === "strokes"} onClick={() => setScTab("strokes")}>Strokes</Tab>
          {hasBBB && <Tab active={scTab === "bbb"} onClick={() => setScTab("bbb")}>🎯 BBB</Tab>}
          {hasCTP && <Tab active={scTab === "ctp"} onClick={() => setScTab("ctp")}>📏 CTP</Tab>}
        </div>

        {scTab === "strokes" && (
          <div>
            <div style={{ display: "flex", gap: 4, marginBottom: 12 }}>
              <Tab active={editingHoleRange === "front"} onClick={() => setEditingHoleRange("front")}>Front 9</Tab>
              <Tab active={editingHoleRange === "back"} onClick={() => setEditingHoleRange("back")}>Back 9</Tab>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden" }}>
                <thead>
                  <tr style={{ background: "var(--bg-hover)" }}>
                    <th style={thStyle}>Hole</th>
                    {dispHoles.map(i => <th key={i} style={{ ...thStyle, minWidth: 48 }}>{i + 1}</th>)}
                    <th style={{ ...thStyle, minWidth: 48 }}>Tot</th>
                  </tr>
                  <tr style={{ background: "var(--bg-card)" }}>
                    <td style={{ ...tdStyle, fontWeight: 600, color: "var(--text-muted)", fontSize: 11 }}>PAR</td>
                    {dispHoles.map(i => <td key={i} style={{ ...tdStyle, color: "var(--text-muted)" }}>{holes[i]?.par}</td>)}
                    <td style={{ ...tdStyle, fontWeight: 700 }}>{dispHoles.reduce((s, i) => s + (holes[i]?.par || 0), 0)}</td>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style={{ ...tdStyle, fontWeight: 700 }}>Score</td>
                    {dispHoles.map(i => (
                      <td key={i} style={{ ...tdStyle, padding: 3 }}>
                        <ScoreInput value={playerScores[i] || null} par={holes[i]?.par || 4} onChange={val => { saveScores({ ...scores, [currentPlayer.id]: { ...playerScores, [i]: val } }); }} />
                      </td>
                    ))}
                    <td style={{ ...tdStyle, fontWeight: 900, fontSize: 18, fontFamily: "var(--ff-display)" }}>{dispHoles.reduce((s, i) => s + (playerScores[i] || 0), 0) || "-"}</td>
                  </tr>
                  <tr style={{ background: "var(--bg-card)" }}>
                    <td style={{ ...tdStyle, fontSize: 10, color: "var(--text-muted)" }}>+/-</td>
                    {dispHoles.map(i => (
                      <td key={i} style={{ ...tdStyle, fontSize: 10 }}>
                        {playerScores[i] != null ? <span style={{ color: getScoreColor(playerScores[i], holes[i]?.par || 4) === "transparent" ? "var(--text-muted)" : getScoreColor(playerScores[i], holes[i]?.par || 4) }}>{getScoreName(playerScores[i], holes[i]?.par || 4)}</span> : "-"}
                      </td>
                    ))}
                    <td style={{ ...tdStyle, fontWeight: 700, color: (() => { const t = dispHoles.reduce((s, i) => s + (playerScores[i] || 0), 0); const p = dispHoles.reduce((s, i) => s + (playerScores[i] != null ? (holes[i]?.par || 4) : 0), 0); return t - p < 0 ? "#22c55e" : t - p > 0 ? "#ef4444" : "var(--text-muted)"; })() }}>
                      {(() => { const t = dispHoles.reduce((s, i) => s + (playerScores[i] || 0), 0); const p = dispHoles.reduce((s, i) => s + (playerScores[i] != null ? (holes[i]?.par || 4) : 0), 0); return !t ? "-" : (t - p >= 0 ? "+" : "") + (t - p); })()}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {scTab === "bbb" && hasBBB && (
          <div>
            <p style={{ color: "var(--text-muted)", fontSize: 13, marginBottom: 16 }}>Select which player earned each point per hole. Your total: <strong style={{ color: "var(--gold)" }}>{getBBBPoints(currentPlayer.id)} pts</strong></p>
            <div style={{ display: "grid", gap: 12 }}>
              {Array.from({ length: 18 }, (_, i) => {
                const hd = bbbData[i] || {};
                return (
                  <Card key={i} style={{ padding: 14 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                      <span style={{ fontWeight: 700, color: "var(--accent)", fontFamily: "var(--ff-display)", fontSize: 16 }}>Hole {i + 1}</span>
                      <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Par {holes[i]?.par}</span>
                    </div>
                    <div style={{ display: "grid", gap: 8 }}>
                      {BBB_CATS.map(cat => (
                        <div key={cat.key} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ width: 100, fontSize: 12, color: "var(--text-muted)", display: "flex", alignItems: "center", gap: 4 }}><span>{cat.emoji}</span> {cat.label}</span>
                          <select value={hd[cat.key] || ""} onChange={e => { saveBbb({ ...bbbData, [i]: { ...hd, [cat.key]: e.target.value || null } }); }}
                            style={{ ...miniInput, flex: 1, textAlign: "left", padding: "6px 10px" }}>
                            <option value="">— select player —</option>
                            {players.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                          </select>
                        </div>
                      ))}
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        )}

        {scTab === "ctp" && hasCTP && (() => {
          const pHoles = holes.map((h, i) => h.par === 3 ? i : -1).filter(i => i >= 0);
          const myData = ctpData[currentPlayer.id] || {};
          if (pHoles.length === 0) return <p style={{ color: "var(--text-muted)", padding: 20, textAlign: "center" }}>No Par 3 holes on this course.</p>;
          return (
            <div>
              <p style={{ color: "var(--text-muted)", fontSize: 13, marginBottom: 16 }}>Enter your distance to the pin (in feet) on each Par 3.</p>
              <div style={{ display: "grid", gap: 12 }}>
                {pHoles.map(i => (
                  <Card key={i} style={{ padding: 14 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <div>
                        <span style={{ fontWeight: 700, color: "var(--accent)", fontFamily: "var(--ff-display)", fontSize: 16 }}>Hole {i + 1}</span>
                        <span style={{ fontSize: 12, color: "var(--text-muted)", marginLeft: 8 }}>Par 3 &middot; {holes[i]?.yards || "?"} yds</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <input type="number" step="0.1" min="0" placeholder="Dist" value={myData[i] ?? ""} style={{ ...miniInput, width: 80 }}
                          onChange={e => { const val = e.target.value === "" ? null : parseFloat(e.target.value); saveCtp({ ...ctpData, [currentPlayer.id]: { ...(ctpData[currentPlayer.id] || {}), [i]: val } }); }} />
                        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>ft</span>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          );
        })()}
      </div>
    );
  }

  // ═══════════════════════ LEADERBOARD ═══════════════════════
  if (view === VIEWS.LEADERBOARD) {
    const leaderboard = getLeaderboard();
    const fmt = tournament?.format || "gross";
    const isSf = fmt === "stableford";
    const cPar = getCoursePar();

    return shell(
      <div>
        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <p style={{ color: "var(--accent)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.1em", margin: "0 0 4px" }}>{tournament?.name}</p>
          <h2 style={{ fontFamily: "var(--ff-display)", fontSize: 30, margin: "0 0 4px" }}>Leaderboard</h2>
          <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>{GAME_FORMATS[fmt]?.name} &middot; {course.name} &middot; Par {cPar}</p>
          <p style={{ color: "var(--text-muted)", fontSize: 11, margin: "6px 0 0" }}>Auto-refreshes every 5s</p>
        </div>

        <div style={{ display: "flex", gap: 0, borderBottom: "1px solid var(--border)", marginBottom: 16, flexWrap: "wrap" }}>
          <Tab active={lbTab === "main"} onClick={() => setLbTab("main")}>🏌️ Scores</Tab>
          {hasBBB && <Tab active={lbTab === "bbb"} onClick={() => setLbTab("bbb")}>🎯 BBB</Tab>}
          {hasCTP && <Tab active={lbTab === "ctp"} onClick={() => setLbTab("ctp")}>📏 CTP</Tab>}
        </div>

        {lbTab === "main" && (
          <div style={{ borderRadius: 16, overflow: "hidden", border: "1px solid var(--border)" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ background: "var(--bg-hover)" }}>
                  <th style={{ ...thStyle, width: 36 }}>Pos</th>
                  <th style={{ ...thStyle, textAlign: "left" }}>Player</th>
                  <th style={thStyle}>{isSf ? "Pts" : "Score"}</th>
                  {!GAME_FORMATS[fmt]?.team && <th style={thStyle}>Gross</th>}
                  {fmt === "net" && <th style={thStyle}>Net</th>}
                  {hasBBB && !GAME_FORMATS[fmt]?.team && <th style={{ ...thStyle, color: "var(--gold)" }}>BBB</th>}
                  <th style={thStyle}>Thru</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((e, i) => {
                  const stp = e.score - (e.holes > 0 ? getCoursePar(e.holes) : 0);
                  const ds = isSf ? e.score : e.holes === 0 ? "-" : e.holes === 18 ? e.score : (stp >= 0 ? "+" : "") + stp;
                  return (
                    <tr key={i} style={{ borderBottom: "1px solid var(--border)", background: i === 0 ? "var(--accent-dim)" + "44" : "transparent" }}>
                      <td style={{ ...tdStyle, fontWeight: 900, color: i < 3 ? "var(--accent)" : "var(--text-muted)", fontFamily: "var(--ff-display)", fontSize: 17 }}>{i === 0 ? "🏆" : i + 1}</td>
                      <td style={{ ...tdStyle, textAlign: "left" }}>
                        <div style={{ fontWeight: 700 }}>{e.name}</div>
                        {e.isTeam && <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{e.members?.map(m => m.player?.name).join(" & ")}</div>}
                        {!e.isTeam && e.group && <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Group {e.group}</div>}
                      </td>
                      <td style={{ ...tdStyle, fontWeight: 900, fontSize: 19, fontFamily: "var(--ff-display)", color: e.holes === 0 ? "var(--text-muted)" : isSf ? "var(--accent)" : stp < 0 ? "#22c55e" : stp > 0 ? "#ef4444" : "var(--text)" }}>{ds}</td>
                      {!GAME_FORMATS[fmt]?.team && <td style={{ ...tdStyle, color: "var(--text-muted)" }}>{e.gross || "-"}</td>}
                      {fmt === "net" && <td style={{ ...tdStyle, color: "var(--text-muted)" }}>{e.net || "-"}</td>}
                      {hasBBB && !GAME_FORMATS[fmt]?.team && <td style={{ ...tdStyle, color: "var(--gold)", fontWeight: 700 }}>{e.bbbPts || 0}</td>}
                      <td style={tdStyle}>{e.holes === 18 ? <span style={{ color: "var(--accent)", fontWeight: 700 }}>F</span> : e.holes === 0 ? <span style={{ color: "var(--text-muted)" }}>-</span> : e.holes}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {lbTab === "bbb" && hasBBB && (() => {
          const bbbLb = getBBBLeaderboard();
          return (
            <div>
              <div style={{ borderRadius: 16, overflow: "hidden", border: "1px solid var(--border)", marginBottom: 24 }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr style={{ background: "var(--bg-hover)" }}>
                      <th style={{ ...thStyle, width: 36 }}>Pos</th>
                      <th style={{ ...thStyle, textAlign: "left" }}>Player</th>
                      <th style={thStyle}>🟢 Bingo</th>
                      <th style={thStyle}>🎯 Bango</th>
                      <th style={thStyle}>⛳ Bongo</th>
                      <th style={{ ...thStyle, fontWeight: 900 }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bbbLb.map((e, i) => (
                      <tr key={e.id} style={{ borderBottom: "1px solid var(--border)", background: i === 0 && e.total > 0 ? "#3b2a0a44" : "transparent" }}>
                        <td style={{ ...tdStyle, fontWeight: 900, color: i === 0 && e.total > 0 ? "var(--gold)" : "var(--text-muted)", fontFamily: "var(--ff-display)", fontSize: 17 }}>{i === 0 && e.total > 0 ? "🏆" : i + 1}</td>
                        <td style={{ ...tdStyle, textAlign: "left", fontWeight: 700 }}>{e.name}</td>
                        <td style={tdStyle}>{e.bingo}</td>
                        <td style={tdStyle}>{e.bango}</td>
                        <td style={tdStyle}>{e.bongo}</td>
                        <td style={{ ...tdStyle, fontWeight: 900, fontSize: 18, fontFamily: "var(--ff-display)", color: "var(--gold)" }}>{e.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <h3 style={{ fontFamily: "var(--ff-display)", fontSize: 18, margin: "0 0 12px" }}>Hole-by-Hole</h3>
              <div style={{ overflowX: "auto", borderRadius: 12, border: "1px solid var(--border)" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                  <thead><tr style={{ background: "var(--bg-hover)" }}><th style={thStyle}>Hole</th><th style={thStyle}>🟢 Bingo</th><th style={thStyle}>🎯 Bango</th><th style={thStyle}>⛳ Bongo</th></tr></thead>
                  <tbody>
                    {Array.from({ length: 18 }, (_, i) => {
                      const hd = bbbData[i] || {};
                      const gn = (pid) => players.find(p => p.id === pid)?.name || "-";
                      return (
                        <tr key={i} style={{ borderBottom: i === 8 ? "3px solid var(--accent-dim)" : "1px solid var(--border)" }}>
                          <td style={{ ...tdStyle, fontWeight: 700, color: "var(--accent)" }}>{i + 1}</td>
                          <td style={{ ...tdStyle, color: hd.bingo ? "#22c55e" : "var(--text-muted)" }}>{hd.bingo ? gn(hd.bingo) : "-"}</td>
                          <td style={{ ...tdStyle, color: hd.bango ? "var(--gold)" : "var(--text-muted)" }}>{hd.bango ? gn(hd.bango) : "-"}</td>
                          <td style={{ ...tdStyle, color: hd.bongo ? "var(--accent)" : "var(--text-muted)" }}>{hd.bongo ? gn(hd.bongo) : "-"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}

        {lbTab === "ctp" && hasCTP && (() => {
          const ctpLb = getCTPLeaderboard();
          const pHoles = courseHoles.map((h, i) => h.par === 3 ? i : -1).filter(i => i >= 0);
          return (
            <div>
              <p style={{ color: "var(--text-muted)", fontSize: 13, marginBottom: 16 }}>All Par 3 measurements ranked — closest across all holes wins overall.</p>
              {ctpLb.length === 0 ? (
                <Card style={{ textAlign: "center" }}><p style={{ color: "var(--text-muted)" }}>No measurements yet.</p></Card>
              ) : (
                <div style={{ borderRadius: 16, overflow: "hidden", border: "1px solid var(--border)", marginBottom: 24 }}>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead><tr style={{ background: "var(--bg-hover)" }}><th style={{ ...thStyle, width: 36 }}>Pos</th><th style={{ ...thStyle, textAlign: "left" }}>Player</th><th style={thStyle}>Hole</th><th style={thStyle}>Distance</th></tr></thead>
                    <tbody>
                      {ctpLb.map((e, i) => (
                        <tr key={i} style={{ borderBottom: "1px solid var(--border)", background: i === 0 ? "#3b2a0a44" : "transparent" }}>
                          <td style={{ ...tdStyle, fontWeight: 900, color: i === 0 ? "var(--gold)" : "var(--text-muted)", fontFamily: "var(--ff-display)", fontSize: 17 }}>{i === 0 ? "🏆" : i + 1}</td>
                          <td style={{ ...tdStyle, textAlign: "left", fontWeight: 700 }}>{e.name}</td>
                          <td style={{ ...tdStyle, color: "var(--accent)" }}>#{e.hole}</td>
                          <td style={{ ...tdStyle, fontWeight: 900, fontSize: 16, fontFamily: "var(--ff-display)", color: i === 0 ? "var(--gold)" : "var(--text)" }}>{e.distance} ft</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <h3 style={{ fontFamily: "var(--ff-display)", fontSize: 18, margin: "0 0 12px" }}>Per-Hole Leaders</h3>
              <div style={{ display: "grid", gap: 10 }}>
                {pHoles.map(hi => {
                  const hEntries = ctpLb.filter(e => e.hole === hi + 1);
                  const w = hEntries[0];
                  return (
                    <Card key={hi} style={{ padding: 14 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div><span style={{ fontWeight: 700, color: "var(--accent)", fontFamily: "var(--ff-display)" }}>Hole {hi + 1}</span><span style={{ fontSize: 12, color: "var(--text-muted)", marginLeft: 8 }}>{courseHoles[hi]?.yards || "?"} yds</span></div>
                        {w ? <div><span style={{ fontWeight: 700, color: "var(--gold)" }}>{w.name}</span><span style={{ fontSize: 13, color: "var(--text-muted)", marginLeft: 8 }}>{w.distance} ft</span></div> : <span style={{ color: "var(--text-muted)", fontSize: 13 }}>No entries</span>}
                      </div>
                      {hEntries.length > 1 && <div style={{ marginTop: 6, fontSize: 12, color: "var(--text-muted)" }}>{hEntries.slice(1).map((e, j) => <span key={j} style={{ marginRight: 12 }}>{j + 2}. {e.name} ({e.distance} ft)</span>)}</div>}
                    </Card>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </div>
    );
  }

  // ═══════════════════════ ADMIN ═══════════════════════
  if (view === VIEWS.ADMIN) return shell(
    <div>
      <h2 style={{ fontFamily: "var(--ff-display)", fontSize: 28, marginBottom: 24 }}>Admin Panel</h2>
      <Card>
        <h3 style={{ fontFamily: "var(--ff-display)", fontSize: 18, margin: "0 0 12px" }}>Tournament Info</h3>
        <p style={{ color: "var(--text-muted)", margin: "4px 0", fontSize: 14 }}>Name: <strong style={{ color: "var(--text)" }}>{tournament?.name}</strong></p>
        <p style={{ color: "var(--text-muted)", margin: "4px 0", fontSize: 14 }}>Format: <strong style={{ color: "var(--text)" }}>{GAME_FORMATS[tournament?.format]?.name}</strong></p>
        {sideGames.length > 0 && <p style={{ color: "var(--gold)", margin: "4px 0", fontSize: 14 }}>Side Games: <strong>{sideGames.map(s => SIDE_GAMES[s]?.name).join(", ")}</strong></p>}
        <p style={{ color: "var(--text-muted)", margin: "4px 0", fontSize: 14 }}>Course: <strong style={{ color: "var(--text)" }}>{course.name}</strong></p>
        <p style={{ color: "var(--text-muted)", margin: "4px 0", fontSize: 14 }}>Players: <strong style={{ color: "var(--text)" }}>{players.length}</strong></p>
      </Card>
      <Card>
        <h3 style={{ fontFamily: "var(--ff-display)", fontSize: 18, margin: "0 0 12px" }}>Scores Overview</h3>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ background: "var(--bg-hover)" }}>
                <th style={{ ...thStyle, textAlign: "left" }}>Player</th><th style={thStyle}>Thru</th><th style={thStyle}>Gross</th><th style={thStyle}>+/-</th>
                {hasBBB && <th style={{ ...thStyle, color: "var(--gold)" }}>BBB</th>}
              </tr>
            </thead>
            <tbody>
              {players.map(p => {
                const { gross, holes } = getPlayerTotal(p.id); const diff = gross - getCoursePar(holes);
                return (
                  <tr key={p.id} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ ...tdStyle, textAlign: "left", fontWeight: 600 }}>{p.name}</td>
                    <td style={tdStyle}>{holes}</td><td style={tdStyle}>{gross || "-"}</td>
                    <td style={{ ...tdStyle, color: diff < 0 ? "#22c55e" : diff > 0 ? "#ef4444" : "var(--text-muted)", fontWeight: 700 }}>{holes ? (diff >= 0 ? "+" : "") + diff : "-"}</td>
                    {hasBBB && <td style={{ ...tdStyle, color: "var(--gold)", fontWeight: 700 }}>{getBBBPoints(p.id)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <Card>
        <h3 style={{ fontFamily: "var(--ff-display)", fontSize: 18, margin: "0 0 12px" }}>Quick Actions</h3>
        <div style={{ display: "grid", gap: 10 }}>
          <button onClick={async () => { await saveScores({}); await saveBbb({}); await saveCtp({}); }} style={btnStyle("var(--bg-hover)", "var(--text)", true)}>Reset All Scores & Side Games</button>
          <button onClick={() => { setView(VIEWS.SETUP); setSetupStep(2); }} style={btnStyle("var(--bg-hover)", "var(--text)", true)}>Edit Players</button>
          <button onClick={resetTournament} style={{ ...btnStyle("#991b1b", "#fff"), border: "1px solid var(--danger)" }}>Delete Tournament</button>
        </div>
      </Card>
    </div>
  );

  return null;
}

const btnStyle = (bg, color, outline) => ({ background: bg, color, border: outline ? `2px solid ${color}` : "none", borderRadius: 12, padding: "14px 24px", fontFamily: "var(--ff-body)", fontSize: 15, fontWeight: 700, cursor: "pointer", transition: "all 0.2s" });
const labelStyle = { display: "block", fontSize: 13, fontWeight: 600, color: "var(--text-muted)", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.05em" };
const inputStyle = { width: "100%", padding: "12px 14px", background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 10, color: "var(--text)", fontSize: 15, fontFamily: "var(--ff-body)", marginBottom: 12, boxSizing: "border-box" };
const miniInput = { padding: "6px 8px", background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 6, color: "var(--text)", fontSize: 13, fontFamily: "var(--ff-body)", textAlign: "center" };
const thStyle = { padding: "10px 8px", textAlign: "center", fontSize: 11, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.04em" };
const tdStyle = { padding: "10px 8px", textAlign: "center", fontSize: 14 };

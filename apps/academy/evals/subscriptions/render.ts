import { models } from "./agent.ts";
import { modelNames } from "./results.ts";
import {
  breakdown,
  inputCoverage,
  type Observation,
  type totals,
} from "./observations.ts";

const escape = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function taskRow(row: Observation) {
  const { task, trials, controls } = row;
  const count = controls.filter((c) => c.controlOK).length;
  const group = row.included
    ? "matched"
    : task.scope !== "docs-next"
      ? "separate"
      : "open";
  const direction = modelNames.flatMap((actor) => {
    const scores = trials.filter((t) => t.actor === actor).map((t) => t.reward);
    if (scores.includes(null) || scores[0] === scores[1]) return [];
    return [scores[0] === 1 ? "with" : "without"];
  });
  if (row.included) {
    direction.push(trials.every((t) => t.launchHash) ? "recorded" : "legacy");
    for (const trial of trials) {
      if (trial.condition === "docs" && trial.reward === 0)
        direction.push(
          trial.relevantPages.length ? "referenced" : "unreferenced",
        );
    }
  }
  const details = trials
    .map((t) => {
      const status =
        t.reward === 1 ? "pass" : t.reward === 0 ? "fail" : "pending";
      const label = [
        t.actor,
        t.condition,
        t.outcome,
        ...(t.agentSeconds
          ? [Math.round(t.agentSeconds) + "s", t.calls + " calls"]
          : []),
        ...t.failures,
        ...t.relevantPages,
      ].join(" · ");
      return `<td class="${status}" title="${escape(label)}">${escape(t.outcome)}</td>`;
    })
    .join("");
  const failures = trials
    .filter((t) => t.failures.length)
    .map(
      (t) =>
        `<li>${t.actor} · ${t.condition} — ${escape(t.failures.join(" · "))}</li>`,
    )
    .join("");
  const identity =
    task.id === task.name ? task.name : task.id + " · " + task.name;
  const missed =
    row.included &&
    !trials.some((t) => t.condition === "docs" && t.reward === 1);
  const paths = trials
    .filter((t) => t.condition === "docs" && t.relevantPages.length)
    .map((t) => `<li>${t.actor} · ${escape(t.relevantPages.join(", "))}</li>`)
    .join("");
  return `<tr data-section="${escape(task.primary?.split("/")[0] ?? "")}" data-scope="${group} ${direction.join(" ")}${missed ? " missed" : ""}">
    <td><details><summary><small>${escape(identity)}</small>${escape(task.goal)}</summary>
      <p>${escape(task.primary ?? "CLI only")} · ${task.tier} · ${task.release}</p>
      <p>${row.included ? "Included in the paired comparison" : group === "separate" ? "Reported separately" : "Awaiting valid controls or trials"}</p>
      ${paths ? "<p>Mapped pages named in successful commands</p><ul>" + paths + "</ul>" : ""}
      ${failures ? "<ul>" + failures + "</ul>" : ""}
    </details></td>
    <td class="${row.verified ? "ok" : "pending"}">${count}/${controls.length}</td>${details}</tr>`;
}

export function render(
  summary: ReturnType<typeof totals>,
  rows: Observation[],
  hash: string,
) {
  const coverage = inputCoverage(rows);
  const sections = breakdown(rows, "section");
  const sectionRows = [...sections, ...breakdown(rows, "tier")]
    .map(
      (entry) =>
        `<tr><th scope="row">${escape(entry.name)}</th><td>${entry.matched} / ${entry.tasks}</td>${entry.scores.map((s) => `<td>${s.total ? s.docs + " / " + s.stripped : "—"}</td>`).join("")}</tr>`,
    )
    .join("");
  const chart = summary.scores
    .map((score) => {
      const bar = (name: string, value: number, color: string) => {
        const fraction = score.total ? (value / score.total) * 100 : 0;
        return `<div class="bar"><span>${name}</span><div class="track"><div style="background:${color};width:${fraction}%"></div></div>
      <b>${score.total ? value + " / " + score.total + " · " + fraction.toFixed(1) + "%" : "—"}</b></div>`;
      };
      return `<section><h2>${score.model}</h2><small>${models[score.model]}</small>
      ${bar("With docs", score.docs, "#096d64")}${bar("Without", score.stripped, "#70609a")}
      <p>${score.differencePP === null ? "Awaiting pairs" : (score.differencePP > 0 ? "+" : "") + score.differencePP + " percentage points"}</p>
      <div class="pairs">${score.withOnly} only with docs · ${score.withoutOnly} only without<br>${score.both} passed both · ${score.neither} passed neither</div></section>`;
    })
    .join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Academy · Docs-next evaluation</title><style>
*{box-sizing:border-box}body{font:15px/1.55 system-ui,sans-serif;background:#f5f6f3;color:#192d32;margin:0}
main{max-width:1450px;margin:auto;padding:clamp(18px,4vw,60px)}h1,h2,p{margin:0}h1{font-size:clamp(26px,4vw,43px);letter-spacing:-.04em;line-height:1.2;margin:9px 0}
h2{text-transform:capitalize;font-size:21px}small,.kicker{color:#42606a;font:12px/1.55 ui-monospace,monospace}.kicker{letter-spacing:.08em;font-weight:700}
.sub{max-width:86ch;color:#425a60;margin-bottom:20px}.grid{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(min(100%,335px),1fr));margin:26px 0 18px}
section,.wrap{background:white;border:1px solid #d9e0db;border-radius:12px}section{padding:19px}section p{font-weight:650;margin:17px 0 5px}
.bar{display:grid;align-items:center;grid-template-columns:68px 1fr 120px;gap:9px;font-size:13px;margin-top:14px}.bar b{text-align:right;font-variant-numeric:tabular-nums}
.track,.track div{height:10px;border-radius:4px}.track{background:#eef0f0}.pairs,footer{font-size:13px;color:#486168}
nav{display:flex;flex-wrap:wrap;gap:6px 20px;font-size:14px;margin:20px 0}nav a{color:#006454;text-underline-offset:3px}nav a:hover{color:#192d32}
.filters{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:24px 0 12px}input,select{padding:9px 12px;border:1px solid #bfceca;border-radius:7px;font:inherit;background:white;color:inherit}
input{flex:1;min-width:185px}.wrap{overflow:auto}table{border-collapse:collapse;font-size:13px;width:100%;min-width:965px;text-align:center}
th,td{padding:11px;border-bottom:1px solid #e5e9e7}th{background:#edf0ee}td{width:8.8%}td:first-child{width:38.4%;text-align:left}td:nth-child(odd):nth-child(n+3){border-left:1px solid #e5e9e7}
.pass{color:#006454;background:#edf9f4}.fail{color:#883c2d;background:#fff3ee}.pending{color:#657178}.ok{color:#006454}
summary{cursor:pointer;font-weight:550}summary small{display:inline-block;width:94%;padding-bottom:3px}details p{margin-top:9px;color:#53646a}
ul{padding-left:18px;overflow-wrap:anywhere}li+li{margin-top:6px}footer{margin-top:21px;overflow-wrap:anywhere}
.groups{padding:13px 18px}.groups table{min-width:540px;margin-top:12px}.groups th[scope=row]{background:#fff;text-align:left}.groups td{width:17%}.groups tr:last-child td,.groups tr:last-child th{border-bottom:0}
</style></head><body><main>
<div class="kicker">POWERHOUSE ACADEMY / DOCS-NEXT</div><h1>Can a developer finish the task?</h1>
<p class="sub">${summary.completed} of ${summary.trials} model runs graded · ${summary.expectedControls} of ${summary.controls} controls verified · ${summary.verified} of ${rows.length} tasks verified</p>
<p>Scores use the same ${summary.matched} tasks for every model. Each has a passing reference, a rejected starter, rejected wrong solutions and all six model grades.</p>
<div class="grid">${chart}</div>
${coverage ? `<p class="sub"><strong>Input records.</strong> ${escape(coverage.note)}</p>` : ""}
<p class="sub">One fresh project per condition. The stripped project also removes docs pointers and any installed skills. A difference in a single pair is a lead for investigation. It cannot establish why a model succeeded.</p>
<details class="groups wrap"><summary>Passes by primary docs section and task tier</summary>
<p>Each model column shows passes with docs / without docs. A task counts under one primary section, even when several pages may have helped.</p>
<table><thead><tr><th>Section or tier</th><th>Matched / planned</th><th>Haiku</th><th>Sonnet</th><th>Luna</th></tr></thead><tbody>${sectionRows}</tbody></table>
</details>
<details class="groups wrap"><summary>Time and tool use on successful pairs</summary>
<p>Each client’s medians cover tasks it passed in both conditions with recorded times. This includes tool use and excludes grading. Concurrent work can affect elapsed times. The task set can differ between clients.</p>
<table><thead><tr><th>Client</th><th>Pairs</th><th>Seconds with docs</th><th>Seconds without docs</th><th>Calls with docs</th><th>Calls without docs</th></tr></thead>
<tbody>${summary.effort.map((e) => `<tr><th scope="row">${models[e.model]}</th><td>${e.tasks}</td><td>${e.docsSeconds ?? "—"}</td><td>${e.strippedSeconds ?? "—"}</td><td>${e.docsCalls ?? "—"}</td><td>${e.strippedCalls ?? "—"}</td></tr>`).join("")}</tbody></table></details>
<details class="groups wrap"><summary>Page references in trials with docs</summary>
<p>Each matched task counts once per client. A successful command or file read can name a page without the client using it. Indirect reads can leave no matching path. The last two columns split failures by whether a mapped path appeared.</p>
<table><thead><tr><th>Client</th><th>Primary page</th><th>Supporting only</th><th>No mapped path</th><th>Failed with a path</th><th>Failed without a path</th></tr></thead>
<tbody>${summary.references.map((r) => `<tr><th scope="row">${models[r.actor]}</th><td>${r.primary}</td><td>${r.supportingOnly}</td><td>${r.absent}</td><td>${r.failedWithReference}</td><td>${r.failedWithoutReference}</td></tr>`).join("")}</tbody></table></details>
<details class="groups wrap"><summary>Client and tool diagnostics</summary>
<p>These counts cover all graded trials. A failure with no submitted file changes is worth checking for tool problems. Tasks that write to live services can succeed without file edits. These flags do not affect scoring.</p>
<table><thead><tr><th>Client</th><th>Graded</th><th>Sent an empty shell command</th><th>Failed with no file changes</th><th>Both</th></tr></thead>
<tbody>${summary.clients.map((c) => `<tr><th scope="row">${models[c.actor]}</th><td>${c.graded}</td><td>${c.emptyCommands}</td><td>${c.failedWithoutPatch}</td><td>${c.both}</td></tr>`).join("")}</tbody></table></details>
<nav aria-label="Download results">
<a href="paired-differences.csv" download>Pairs with different outcomes (CSV)</a>
<a href="trials.csv" download>Trials (CSV)</a>
<a href="controls.csv" download>Controls (CSV)</a>
<a href="breakdown.csv" download>Sections and tiers (CSV)</a>
</nav>
<div class="filters"><input type="search" id="search" aria-label="Search tasks" placeholder="Search by task, page or goal">
<select id="section" aria-label="Primary section"><option value="">All sections</option>${sections.map((s) => `<option>${escape(s.name)}</option>`).join("")}</select>
<select id="scope" aria-label="Show tasks"><option value="">All tasks</option><option value="matched">Included in comparison</option><option value="open">Missing results or controls</option><option value="with">A model passed only with docs</option><option value="without">A model passed only without docs</option><option value="missed">All three failed with docs</option><option value="referenced">Failed with docs, mapped path seen</option><option value="unreferenced">Failed with docs, no mapped path seen</option>${coverage ? '<option value="recorded">Shared code hash on all six launches</option><option value="legacy">Includes earlier launch records</option>' : ""}<option value="separate">CLI and Studio</option></select>
<span id="count" aria-live="polite">${rows.length} ${rows.length === 1 ? "task" : "tasks"}</span></div>
<div class="wrap"><table><thead><tr><th rowspan="2">Task and measured behavior · expand for details</th><th rowspan="2">Controls</th>
<th colspan="2">Haiku</th><th colspan="2">Sonnet</th><th colspan="2">Luna</th></tr>
<tr>${"<th>With</th><th>Without</th>".repeat(3)}</tr></thead><tbody>${rows.map(taskRow).join("")}</tbody></table></div>
<footer>CLI dispatch (D02) and the older Studio generator (E01) are separate checks. A missing or invalid run stays ungraded. ${summary.excludedAttempts} ungraded or superseded model attempts were excluded. ${summary.regraded} grades used replays of saved submissions.<br>
Results compare clients with the specified models selected. In ${summary.auxiliaryUsage} graded trials the client reported additional model usage. Memory was matched within each task. ${summary.profiles.map((p) => p.tasks + " tasks at " + p.memoryMiB + " MiB").join(", ")}.<br>
Bundle SHA-256 ${hash}</footer></main>
<script>
const search=document.querySelector("#search"),scope=document.querySelector("#scope"),section=document.querySelector("#section");
function filter(){
 let count=0;
 for(const row of document.querySelectorAll("tr[data-scope]")){
  row.hidden=!!(scope.value&&!row.dataset.scope.split(" ").includes(scope.value))||!!(section.value&&row.dataset.section!==section.value)||!row.textContent.toLowerCase().includes(search.value.toLowerCase());
  if(!row.hidden)count++;
 }
 document.querySelector("#count").textContent=count+(count===1?" task":" tasks");
}
search.addEventListener("input",filter);scope.addEventListener("change",filter);section.addEventListener("change",filter);
</script></body></html>`;
}

"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { compareEnergy, energyMetrics, monthNames, numberFromInput } from "./energy-metrics";

const colors = ["#168454", "#6db587", "#b8dec6", "#d9dedb", "#f6cb8e", "#ec9a74", "#d96d57"];
const referenceUrl = "https://enova.no/nb/energimerking/ny-karakterskala";
const climateUrl = "https://www.data.jma.go.jp/tcc/tcc/products/climate/climatview/graph_mkhtml_nrm.php?m=1&n=1492";
const limits: Record<string, readonly number[]> = {
  Småhus:[85,95,155,210,265,315], Boligblokk:[80,95,140,185,230,270],
  Barnehage:[105,120,180,240,300,360], Kontor:[75,90,140,190,235,285],
  Skole:[70,85,150,210,275,340], "Universitet / høyskole":[75,90,140,190,245,295],
  Sykehus:[125,145,220,300,375,455], Sykehjem:[95,115,190,265,340,415],
  Hotell:[100,115,195,275,355,435], Idrettsbygg:[85,100,170,235,305,375],
  Forretningsbygg:[110,130,200,265,330,395], Kulturbygg:[80,95,165,230,300,370],
  "Lett industri / verksted":[95,110,190,270,345,425],
};
const smallHouseCorrection = [800,1600,2500,4100,5800,8000];
const apartmentCorrection = [600,700,900,1100,1300,1500];
const homes = ["Enebolig", "Rekkehus", "Leilighet i blokk"];
const letters = "ABCDEFG".split("");
const osloMonthlyNormals = [-2.3,-2,1.3,6.1,11.4,15.2,17.6,16.4,12,6.5,2.1,-1.4];
const buildingLimits = (building:string,area:number) => {
  const category = building==="Leilighet i blokk" ? "Boligblokk" : homes.includes(building) ? "Småhus" : building.startsWith("Butikk ") ? "Forretningsbygg" : building==="Verksted" ? "Lett industri / verksted" : building;
  const row = Object.hasOwn(limits,category) ? limits[category] : undefined;
  const correction = category==="Småhus" ? smallHouseCorrection : category==="Boligblokk" ? apartmentCorrection : [];
  return row?.map((n,i)=>n+(correction[i]??0)/area);
};
function monthlyShare(month:number, year:number, residential:boolean) {
  const days = osloMonthlyNormals.map((_,i)=>new Date(Date.UTC(year,i+1,0)).getUTCDate());
  const heat = osloMonthlyNormals.map((temp,i)=>Math.max(0,17-temp)*days[i]);
  const weight = residential ? 2/3 : 1/2;
  return weight*heat[month]/heat.reduce((x,y)=>x+y,0)+(1-weight)*days[month]/days.reduce((x,y)=>x+y,0);
}
type Benchmark = { value:number; reference:number; change:number; level:number; rows:number[]; grade:number; area:number; hasAnnualGoal:boolean };
const num = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });
const fieldLayout = "mt-1 block w-full rounded border px-3 py-2.5 text-[var(--ink)]";
const field = fieldLayout+" border-[var(--line)] bg-white";
const requiredField = fieldLayout+" border-[#b39a49] bg-[#fff7d6]";
const requiredMark = <span className="ml-1 text-xs font-semibold text-[#665018]"> (påkrevd)</span>;
const card = "min-w-0 rounded border border-[var(--line)] p-4";
const systems = [
  {id:"radiators",label:"Vannbårne radiatorer"},
  {id:"floor",label:"Vannbåren gulvvarme"},
  {id:"electric",label:"Direkte elektrisk varme (panelovner eller varmekabler)"},
  {id:"pump",label:"Varmepumpe"},
  {id:"district",label:"Fjernvarme"},
  {id:"cooling",label:"Kjøling"},
] as const;
type Result = NonNullable<ReturnType<typeof energyMetrics>> & {year:number; grade:string; compare:ReturnType<typeof compareEnergy>; temp:string; monthlyTemps:string[]; building:string; systems:string[]; benchmark:Benchmark|null; benchmarkNote:string; singleMonth:number|null; residential:boolean; evEnabled:boolean; cars:number; charging:number|null; estimated:boolean; excludingCharging:NonNullable<ReturnType<typeof energyMetrics>>|null};
const noSubscription = () => () => {};
function Scale({ selected }: {selected:number}) {
  return <div aria-hidden="true" className="my-2 grid grid-cols-7 gap-1.5">
    {colors.map((color,index) => <span key={color}
      className={"grid min-h-8 place-items-center rounded-sm text-sm font-black text-black " + (index === selected ? "ring-2 ring-[var(--ink)] ring-offset-2" : "")}
      style={{backgroundColor:color}}>{index === selected ? "●" : ""}</span>)}
  </div>;
}
export default function EnergyCalculator() {
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);
  const [buildingType,setBuildingType] = useState("Kontor");
  const residential = homes.includes(buildingType);
  const [evEnabled,setEvEnabled] = useState(false);
  const [evMethod,setEvMethod] = useState("total");
  const [period,setPeriod] = useState("annual");
  const monthly = period === "monthly";
  const single = period !== "annual" && !monthly;
  const [scope,setScope] = useState("");
  const [result,setResult] = useState<Result|null>(null);
  const [referenceChoice,setReferenceChoice] = useState("");
  const resultHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (result) resultHeading.current?.focus(); }, [result]);
  const [error,setError] = useState("");
  const latestFullYear = new Date().getFullYear() - 1;
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const read = (name:string) => String(data.get(name) ?? "").trim();
    const year = Number(read("year"));
    const area = numberFromInput(read("area"));
    const singleMonth = single ? Number(period) : null;
    const values = monthly ? monthNames.map((_,i) => numberFromInput(read("month"+i))) : [numberFromInput(read("annual"))];
    let metrics = energyMetrics(values,area,year,monthly);
    if (metrics && singleMonth !== null) {
      const days = new Date(Date.UTC(year,singleMonth+1,0)).getUTCDate();
      metrics = {...metrics, average:metrics.perArea * 1000 / (24 * days)};
      if (!Number.isFinite(metrics.average)) metrics = null;
    }
    const previous = numberFromInput(read("previous"));
    if (!metrics || (read("previous") && (!Number.isFinite(previous) || previous <= 0))) {
      setResult(null);
      setError(!Number.isFinite(area) || area <= 0 ? "Skriv inn oppvarmet areal større enn null." : !metrics ? (monthly ? "Fyll inn alle tolv månedene med gyldige kWh-tall. Bruk 0 dersom måleren faktisk viste null." : "Skriv inn et gyldig strømforbruk i kWh.") : "Fjorårets forbruk må være et tall større enn null.");
      return;
    }
    const building = read("building");
    const evOn = evEnabled;
    const evTotal = read("evTotal");
    const evDaily = read("evDaily");
    const evDays = read("evDays");
    const chargeDays = numberFromInput(evDays);
    const maxDays = singleMonth === null
      ? (Date.UTC(year+1,0,1)-Date.UTC(year,0,1))/86400000
      : new Date(Date.UTC(year,singleMonth+1,0)).getUTCDate();
    const usingEstimate = evOn && evMethod === "estimate";
    let charging: number|null = null;
    if (evOn && !usingEstimate && evTotal) charging = numberFromInput(evTotal);
    if (usingEstimate && (evDaily || evDays)) {
      if (!Number.isInteger(chargeDays) || chargeDays < 1 || chargeDays > maxDays || !(numberFromInput(evDaily) > 0)) {
        setResult(null);
        setError("Oppgi kWh per ladedag og antall dager med lading i den valgte perioden.");
        return;
      }
      charging = numberFromInput(evDaily) * chargeDays;
    }
    if (charging !== null && (!Number.isFinite(charging) || charging > metrics.kwh || charging < 0)) {
      setResult(null);
      setError("Ladingen kan ikke være større enn det målte strømforbruket.");
      return;
    }
    const excludingCharging = charging === null ? null : {
      ...metrics,
      kwh: metrics.kwh-charging,
      perArea: (metrics.kwh-charging)/area,
      average: (metrics.kwh-charging)/area*1000/(maxDays*24),
    };
    const scope = read("scope");
    const rowArea = building==="Rekkehus" ? numberFromInput(read("referenceArea")) : area;
    const raw = buildingLimits(building,rowArea);
    const validRow = raw && raw.every(Number.isFinite) && rowArea >= area ? raw : null;
    const evMissing = evOn && charging===null;
    const eligible = scope==="electricity" && !data.getAll("systems").includes("district") && !evMissing;
    const share = singleMonth===null ? 1 : monthlyShare(singleMonth,year,residential);
    const rows = validRow?.map(limit=>limit*share);
    const choice = referenceChoice;
    const attest = letters.indexOf(read("grade"));
    const grade = choice ? letters.indexOf(choice) : attest>=0 && attest<6 ? attest : 1;
    const target = rows?.[grade];
    const value = excludingCharging?.perArea ?? metrics.perArea;
    const benchmarkComparison = eligible && target ? compareEnergy(value,target) : null;
    const benchmark = benchmarkComparison && target && rows ? {...benchmarkComparison,value,reference:target,rows,grade,area,hasAnnualGoal:singleMonth===null} : null;
    const benchmarkNote = !validRow
      ? building==="Rekkehus" ? "Oppgi samlet oppvarmet areal for hele rekkehuset for å bruke småhusgrensene." : "Denne byggtypen har ingen egen rad i Enovas tabell."
      : evMissing ? "Oppgi lading som er med i strømtallet for å sammenligne forbruk uten elbil."
      : "Vi viser bare denne sammenligningen når kjøpt strøm dekker hele energibruken. Andre energikilder kan ikke sammenlignes direkte med de vektede grensene.";
    setError("");
    setResult({...metrics,year,building,singleMonth,residential,evEnabled:evOn,cars:Number(read("cars"))||1,charging,estimated:usingEstimate||read("evQuality")==="estimate",excludingCharging,benchmark,benchmarkNote,systems:data.getAll("systems").map(String),grade:read("grade"),temp:read("temp"),monthlyTemps:monthNames.map((_,i)=>read("temp"+i)),compare:read("previous") ? compareEnergy(metrics.kwh,previous) : null});
  }
  return <section id="energikalkulator" aria-labelledby="energy-title" className="border-y border-[var(--line)] bg-[var(--paper-deep)] py-14 scroll-mt-28 sm:py-20">
    <div className="site-shell">
      <p className="eyebrow">Gratis forbrukssjekk</p>
      <h2 id="energy-title" className="section-title mt-4">Energikalkulator for bygg</h2>
      <p className="mt-5 max-w-2xl text-lg text-[var(--ink-soft)]">Se hvor mye strøm boligen eller næringsbygget bruker per kvadratmeter. Legg inn årsforbruket, tolv måneder eller bare én måned.</p>
      <div className="mt-8 grid items-start gap-6 lg:grid-cols-2">
        <form onSubmit={submit} onChange={()=>{setResult(null);setError("");}} className="min-w-0 space-y-5 rounded-lg border border-[var(--line)] bg-white p-5 sm:p-7">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block font-semibold">Byggtype{requiredMark}<select className={requiredField} name="building" value={buildingType} onChange={(event)=>setBuildingType(event.target.value)}>
              <optgroup label="Bolig">{homes.map(home=><option key={home}>{home}</option>)}</optgroup><optgroup label="Næringsbygg">{Object.keys(limits).filter(name=>name!=="Småhus" && name!=="Boligblokk").map(name=><option key={name}>{name}</option>)}<option>Butikk med matvarer</option><option>Butikk uten matvarer</option><option>Verksted</option><option>Industribygg</option><option>Lager</option><option>Kombinasjonsbygg</option><option>Annet næringsbygg</option></optgroup></select></label>
            <label className="block font-semibold">Oppvarmet areal (m²){requiredMark}<input className={requiredField} name="area" inputMode="decimal" placeholder="f.eks. 1 000" required /></label>
          </div>
          <p className="text-sm text-[var(--ink-soft)]">Bruk oppvarmet areal for den delen av bygget strømtallet gjelder. Ikke legg til garasjeareal bare for å kompensere for strøm fra garasjen.</p>
          <div className="grid gap-4 sm:grid-cols-2">
          <label className="block font-bold">Periode{requiredMark}
            <select name="period" className={requiredField} value={period} onChange={(event)=>setPeriod(event.target.value)}>
              <option value="annual">Hele året (ett totaltall)</option><option value="monthly">Hele året (måned for måned)</option>
              <optgroup label="Én måned">{monthNames.map((month,index)=><option key={month} value={index}>{month}</option>)}</optgroup>
            </select>
          </label>
            <label className="block font-semibold">Forbruksår{requiredMark}<input className={requiredField} name="year" type="number" min="2000" max="2100" key={period} defaultValue={single && Number(period)<new Date().getMonth() ? latestFullYear+1 : latestFullYear} required /></label>
          </div>
          {!monthly ? <div className="grid gap-4">
            <label className="block font-semibold">{single ? "Strømforbruk denne måneden (kWh)" : "Årsforbruk i strøm (kWh)"}{requiredMark}<input className={requiredField} key={period} name="annual" inputMode="decimal" placeholder={single ? "f.eks. 18 000" : "f.eks. 200 000"} required /></label></div> :
            <fieldset><legend className="font-semibold">Strømforbruk per måned (kWh){requiredMark}</legend>
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {monthNames.map((m,i)=><label className="min-w-0 text-sm font-semibold" key={m}>{m}<input aria-required="true" className={requiredField} name={"month"+i} inputMode="decimal" required /></label>)}
              </div>
            </fieldset>}
          <fieldset className="rounded border border-[var(--line)] p-4">
            <legend className="px-1 font-bold">Elbillading <span className="font-normal">(valgfritt)</span></legend>
            <label className="flex items-start gap-2 font-semibold"><input type="checkbox" className="mt-1 accent-[var(--green)]" name="ev" checked={evEnabled} onChange={event=>setEvEnabled(event.target.checked)} />Elbillading er med i det oppgitte strømforbruket</label>
            {evEnabled && <div className="mt-3 space-y-3">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block font-semibold">Antall elbiler{requiredMark}<input className={requiredField} name="cars" type="number" min="1" step="1" defaultValue="1" required /></label>
                <label className="block font-semibold">Slik vil du oppgi ladingen<select className={field} name="evMethod" value={evMethod} onChange={event=>setEvMethod(event.target.value)}><option value="total">Samlet kWh i perioden</option><option value="estimate">KWh per ladedag × ladedager</option></select></label>
              </div>
              {evMethod==="total" ? <div className="grid gap-4 sm:grid-cols-2">
                <label className="block font-semibold">Lading i valgt periode (kWh)<input key={period} className={field} name="evTotal" inputMode="decimal" placeholder="For alle bilene til sammen" /></label>
                <label className="block font-semibold">Hvor kommer tallet fra?<select className={field} name="evQuality"><option value="estimate">Anslag</option><option value="measured">Målt på laderen</option></select></label>
              </div> : <div className="grid gap-4 sm:grid-cols-2">
                <label className="block font-semibold">Samlet kWh per ladedag<input key={period} className={field} name="evDaily" inputMode="decimal" placeholder="f.eks. 70" /></label>
                <label className="block font-semibold">Ladedager i valgt periode<input key={period} className={field} name="evDays" type="number" min="1" step="1" placeholder="f.eks. 20" /></label>
              </div>}
              <p className="text-sm text-[var(--ink-soft)]">Oppgi bare lading som allerede er med i strømtallet. Bruk gjerne kWh fra laderen eller en egen undermåler. Ikke trekk fra lading som ligger utenfor strømtallet.</p>
            </div>}
          </fieldset>
          <fieldset className="rounded border border-[var(--line)] p-4">
            <legend className="px-1 font-bold">Sammenlign med en referanse (valgfritt)</legend>
            <label className="block font-semibold">Bruker boligen eller bygget bare kjøpt strøm?
              <select className={field} name="scope" value={scope} onChange={(event)=>setScope(event.target.value)}>
                <option value="">Usikker eller uten sammenligning</option><option value="electricity">Ja, og strømtallet dekker hele arealet</option><option value="mixed">Nei, vi bruker flere energikilder</option>
              </select>
            </label>
            <p className="mt-2 text-sm text-[var(--ink-soft)]">Har dere for eksempel ved eller fjernvarme, viser vi strømtallet uten å gi det en farge mot referansen.</p>
          </fieldset>
          {buildingType==="Rekkehus" && <label className="block font-semibold">Oppvarmet areal for hele rekkehuset (m²)<input className={field} name="referenceArea" inputMode="decimal" placeholder="Valgfritt, brukes for referansen" /></label>}
          <details className="rounded border border-[var(--line)] p-4"><summary className="cursor-pointer font-semibold">Vis flere valg</summary><div className="mt-4 space-y-4">
<label className="block font-semibold">Antall oppvarmede etasjer <span className="font-normal">(valgfritt)</span><input className={field} name="floors" type="number" min="1" step="1" placeholder="f.eks. 3" /></label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block font-semibold">Vanlig innetemperatur i brukstiden (°C)<input className={field} name="temp" type="number" min="0" max="45" step="0.1" placeholder="Valgfritt" /></label>
            <label className="block font-semibold">Energikarakter fra energiattesten<select className={field} name="grade"><option value="">Ikke oppgitt</option>{letters.map(l=><option key={l}>{l}</option>)}</select></label>
          </div>
          <fieldset className="rounded border border-[var(--line)] p-4">
            <legend className="px-1 font-bold">Varme og kjøling <span className="font-normal">(valgfritt)</span></legend>
            <p className="mb-2 text-sm text-[var(--ink-soft)]">Velg alle som passer. Har dere flere systemer, kan du krysse av flere.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {systems.map(({id,label})=><label className="flex min-w-0 items-start gap-2 text-sm" key={id}><input className="mt-1 accent-[var(--green)]" type="checkbox" name="systems" value={id} /><span>{label}</span></label>)}
            </div>
          </fieldset>
          <label className="block font-semibold">{single ? "Strømforbruk samme måned året før (kWh)" : "Strømforbruk foregående år (kWh)"}<input className={field} key={period} name="previous" inputMode="decimal" placeholder="Valgfritt" /><span className="mt-1 block text-sm font-normal text-[var(--ink-soft)]">Bruk samme areal, målere og avgrensning for begge år.</span></label>
          {monthly && <details className="mt-4"><summary className="cursor-pointer font-semibold">Legg til målte innetemperaturer per måned</summary>
                <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">{monthNames.map((m,i)=><label className="min-w-0 text-sm font-semibold" key={m}>{m} (°C)<input className={field} name={"temp"+i} type="number" min="0" max="45" step="0.1" /></label>)}</div>
              </details>}
          </div></details>
          <button className="button-primary" type="submit" disabled={!hydrated}>Beregn strømforbruk</button>
          {error && <p role="alert" className="font-semibold text-red-800">{error}</p>}
          <p className="text-sm text-[var(--ink-soft)]">Tallene regnes ut i nettleseren og sendes ikke inn.</p>
        </form>
        <div className="min-w-0 rounded-lg border border-[var(--line)] bg-white p-5 sm:p-7" aria-live="polite">
          <h3 ref={resultHeading} tabIndex={-1} className="scroll-mt-24 text-2xl font-extrabold tracking-tight">{result ? result.building+" · "+(result.singleMonth===null ? "" : monthNames[result.singleMonth]+" ")+result.year : "Dette får du svar på"}</h3>
          {!result ? <p className="mt-3 text-[var(--ink-soft)]">Fyll ut de lysegule feltene for å se strømforbruket per m². Du kan også sammenligne med en referanse for byggtypen.</p> :
            <div className="mt-4 space-y-5">
              {result.benchmark ? (() => {
                const initial=result.benchmark;
                const selected=referenceChoice ? letters.indexOf(referenceChoice) : initial.grade;
                const nextReference=initial.rows[selected];
                const next=compareEnergy(initial.value,nextReference);
                const b=next ? {...initial,...next,grade:selected,reference:nextReference} : initial;
                const peak=Math.max(b.reference,b.value,1);
                const diff=(b.value-b.reference)*b.area;
                return <div className={card}>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-soft)]">Forbrukssammenligning, ikke energimerke</p>
                  <h4 className="mt-1 text-xl font-extrabold">{Math.abs(b.change)<(b.hasAnnualGoal ? 0.05 : 0.5)
                    ? "Omtrent på " + (b.hasAnnualGoal ? "årsgrensen for " : "det anslåtte månedsmålet for ") + letters[b.grade]
                    : (b.hasAnnualGoal ? num.format(Math.abs(b.change)) : "Ca. "+Math.round(Math.abs(b.change)))+" % "+(diff<0 ? "under " : "over ")+(b.hasAnnualGoal ? "årsgrensen for " : "anslått månedsmål for ")+letters[b.grade]}</h4>
                  {Math.abs(b.change)>=(b.hasAnnualGoal ? 0.05 : 0.5) && <p className="mt-1 text-sm">{b.hasAnnualGoal ? num.format(Math.round(Math.abs(diff))) : "Ca. "+num.format(Math.round(Math.abs(diff)/10)*10)} kWh {diff<0 ? "under" : "over"} referanse {letters[b.grade]}.</p>}
                  <label className="mt-3 flex flex-wrap items-center gap-2 text-sm font-semibold">Velg mål å sammenligne med<select className="rounded border border-[var(--line)] bg-white px-2 py-1.5" name="referenceGrade" value={letters[b.grade]} onChange={event=>setReferenceChoice(event.target.value)}>{letters.slice(0,6).map(l=><option key={l}>{l}</option>)}</select></label>
                  <div className="mt-3 space-y-2">
                    {[[result.excludingCharging ? "Forbruk uten elbillading" : "Målt strøm",b.value,"#13604b"],[(b.hasAnnualGoal ? "Årsgrense " : "Månedsanslag ") + letters[b.grade],b.reference,"#667570"]].map(([label,value,color])=><div key={label}><div className="flex justify-between gap-2 text-sm"><span>{label}</span><span className="shrink-0">{num.format(Number(value))} kWh/m²</span></div><div aria-hidden="true" className="h-2 overflow-hidden rounded bg-gray-100"><div className="h-full" style={{width:Number(value)/peak*100+"%",backgroundColor:String(color)}} /></div></div>)}
                  </div>
                  <Scale selected={b.level} /><div className="flex justify-between gap-1 text-xs"><span>Under referansen</span><span>Nær referansen</span><span>Over referansen</span></div>
                  <p className="mt-2 text-xs text-[var(--ink-soft)]">{b.hasAnnualGoal ? "Sammenligningen forklarer ikke årsaken til et avvik." : "Dette er et anslag basert på et normalår i Oslo, ikke været der bygget står."}</p>
                  <details className="mt-3 text-sm"><summary className="cursor-pointer font-semibold">Slik er referansen beregnet</summary><ul className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1">{b.rows.map((limit,i)=><li key={i}>{letters[i]}: ≤ {num.format(limit)} kWh/m²</li>)}</ul><p className="mt-1 text-xs text-[var(--ink-soft)]">G har ingen øvre grense. Tallene er grenseverdier, ikke gjennomsnitt for bygg i hver klasse.</p>
                  <p className="mt-2 text-xs text-[var(--ink-soft)]"><a className="underline" href={referenceUrl}>Enovas energiskala fra 2026</a> bygger på normert, vektet levert energi. Målt strøm varierer med vær og bruk. Fargene viser avvik fra valgt referanse, ikke tilstand eller energikarakter.</p>
                  {!b.hasAnnualGoal && <p className="mt-2 text-xs text-[var(--ink-soft)]">Månedsanslaget er ikke en Enova-grense. Modellen fordeler en antatt oppvarmingsandel ({result.residential ? "to tredeler" : "halvparten"}) etter <a className="underline" href={climateUrl}>Oslo-Blindern-normaler</a> med 17 °C som grunntemperatur. Resten fordeles likt per dag. Den bruker ikke faktisk vær eller driftstid for bygget.</p>}
                  </details>
                </div>;
              })() : <div className={card}><h4 className="font-bold">Ingen forbrukssammenligning mot Enova</h4><p className="text-sm text-[var(--ink-soft)]">{result.benchmarkNote}</p></div>}
              <p className="font-semibold">{num.format((result.excludingCharging ?? result).perArea)} kWh/m² {result.singleMonth===null ? "per år" : "denne måneden"}{result.excludingCharging ? " uten elbillading" : ""}.</p>
              {result.grade && <p className="text-sm">Energikarakter fra energiattesten: <strong>{result.grade}</strong></p>}
              <Link className="button-primary" href="/kontakt">{result.benchmark ? "Be oss vurdere avviket" : "Be om en energivurdering"}</Link>
              <details className="rounded border border-[var(--line)] p-4"><summary className="cursor-pointer font-semibold">Vis flere forbrukstall</summary><div className="mt-3 space-y-4">
              <dl className="grid gap-3 sm:grid-cols-2">
                <div className={card}><dt className="text-sm">Strøm per kvadratmeter</dt><dd className="mt-1 text-2xl font-extrabold">{num.format(result.perArea)} <span className="text-sm">kWh/m² {result.singleMonth===null ? "per år" : "denne måneden"}</span></dd></div>
                <div className={card}><dt className="text-sm">Gjennomsnittlig effekt</dt><dd className="mt-1 text-2xl font-extrabold">{num.format(result.average)} <span className="text-sm">W/m²</span></dd></div>
              </dl>
              {result.excludingCharging && <div className={card}>
                <h4 className="text-lg font-extrabold">Strøm til bygget uten elbillading</h4>
                <p>{num.format(result.excludingCharging.kwh)} kWh · {num.format(result.excludingCharging.perArea)} kWh/m² {result.singleMonth===null ? "per år" : "denne måneden"} · {num.format(result.excludingCharging.average)} W/m² i snitt</p>
                <p className="mt-1 text-sm text-[var(--ink-soft)]">{num.format(result.charging ?? 0)} kWh {result.estimated ? "(anslått)" : "(målt)"} er trukket fra for {result.cars} {result.cars===1 ? "elbil" : "elbiler"}.</p>
              </div>}
              {result.evEnabled && result.charging===null && <p className="text-sm text-[var(--ink-soft)]">Elbillading er ikke trukket fra fordi det ikke er oppgitt noe ladetall.</p>}
              <p className="text-sm text-[var(--ink-soft)]">Målt strøm totalt: {num.format(result.kwh)} kWh strøm.{result.temp && " Oppgitt temperatur i brukstiden: "+num.format(Number(result.temp))+" °C."} Gjennomsnittlig effekt er ikke effekttoppen eller byggets varmetap. Fjernvarme og annen energi er ikke med i strømtallet.</p>

              {result.compare && <div className={card}><h4 className="font-bold">Sammenlignet med {result.singleMonth!==null ? monthNames[result.singleMonth].toLowerCase()+" " : ""}{result.year-1}</h4>
                <p>{Math.abs(result.compare.change)<0.05 ? "Omtrent uendret strømforbruk" : num.format(Math.abs(result.compare.change))+" % "+(result.compare.change<0 ? "lavere" : "høyere")+" strømforbruk"}</p>
                <Scale selected={result.compare.level} /><div className="flex justify-between text-xs"><span>Lavere forbruk</span><span>Lite endring</span><span>Høyere forbruk</span></div>
                <p className="mt-2 text-xs text-[var(--ink-soft)]">{result.excludingCharging ? "Sammenligningen bruker målt strøm før fratrekk for elbil i begge perioder. " : ""}Ikke korrigert for utetemperatur, brukstid eller endringer i bygget.</p></div>}
              {result.months.length>0 && <div className={card}><h4 className="font-bold">Forbruk måned for måned</h4>{result.excludingCharging && <p className="text-xs text-[var(--ink-soft)]">Tabellen viser målt strøm før fratrekk for elbil.</p>}
                <table className="mt-2 w-full text-left text-sm"><thead><tr><th scope="col">Måned</th><th scope="col" className="text-right">kWh</th><th scope="col" className="text-right">W/m²</th>{result.monthlyTemps.some(Boolean)&&<th scope="col" className="text-right">Inne °C</th>}</tr></thead><tbody>
                {result.months.map((m,i)=><tr key={m.name} className="border-t border-[var(--line)]"><th scope="row" className="py-1 font-normal">{m.name}</th><td className="text-right">{num.format(m.kwh)}</td><td className="text-right">{num.format(m.average)}</td>{result.monthlyTemps.some(Boolean)&&<td className="text-right">{result.monthlyTemps[i] ? num.format(Number(result.monthlyTemps[i])) : "–"}</td>}</tr>)}
                </tbody></table></div>}
              {result.systems.length>0 && <div className={card}><h4 className="font-bold">Oppgitt varme og kjøling</h4>
                <p className="mt-1 text-sm text-[var(--ink-soft)]">{systems.filter(({id})=>result.systems.includes(id)).map(({label})=>label).join(" · ")}</p></div>}
              </div></details>
            </div>}
        </div>
      </div>
    </div>
  </section>;
}

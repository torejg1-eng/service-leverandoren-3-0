"use client";

import Link from "next/link";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { compareEnergy, energyMetrics, monthNames, numberFromInput } from "./energy-metrics";

const colors = ["#168454", "#6db587", "#b8dec6", "#d9dedb", "#f6cb8e", "#ec9a74", "#d96d57"];
const referenceUrl = "https://sintef.brage.unit.no/sintef-xmlui/bitstream/handle/11250/3083980/ZEN%2BRapport%2B50.pdf?isAllowed=y&sequence=2#page=56";
const reference: Record<string, number> = { Kontor: 210, "Butikk uten matvarer": 240, "Butikk med matvarer": 540, Skole: 170, Hotell: 275, Verksted: 180 };
const homes = ["Enebolig", "Rekkehus", "Leilighet i blokk"];
const letters = "ABCDEFG".split("");
const num = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });
const field = "mt-1 block w-full rounded border border-[var(--line)] bg-white px-3 py-2.5 text-[var(--ink)]";
const card = "min-w-0 rounded border border-[var(--line)] p-4";
const systems = [
  {id:"radiators",label:"Vannbårne radiatorer"},
  {id:"floor",label:"Vannbåren gulvvarme"},
  {id:"electric",label:"Direkte elektrisk varme (panelovner eller varmekabler)"},
  {id:"pump",label:"Varmepumpe"},
  {id:"district",label:"Fjernvarme"},
  {id:"cooling",label:"Kjøling"},
] as const;
type Result = NonNullable<ReturnType<typeof energyMetrics>> & {year:number; grade:string; compare:ReturnType<typeof compareEnergy>; temp:string; monthlyTemps:string[]; building:string; systems:string[]; benchmark:{value:number; reference:number; change:number; level:number}|null; missingReference:boolean; singleMonth:number|null; residential:boolean; evEnabled:boolean; cars:number; charging:number|null; estimated:boolean; excludingCharging:NonNullable<ReturnType<typeof energyMetrics>>|null};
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
    const evOn = residential && evEnabled;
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
    const scope = single ? "" : read("scope");
    const other = numberFromInput(read("other"));
    if (scope === "combined" && (!Number.isFinite(other) || other <= 0)) {
      setResult(null);
      setError("Oppgi samlet levert energi utenom strøm i kWh, eller velg «Usikkert / ikke alle tall».");
      return;
    }
    const target = Object.hasOwn(reference,building) ? reference[building] : undefined;
    const combined = ((excludingCharging?.kwh ?? metrics.kwh) + (scope === "combined" ? other : 0)) / area;
    const eligible = scope === "combined" || (scope === "electricity" && !data.getAll("systems").includes("district"));
    const benchmarkComparison = target && eligible ? compareEnergy(combined,target) : null;
    const benchmark = benchmarkComparison && target ? {...benchmarkComparison,value:combined,reference:target} : null;
    setError("");
    setResult({...metrics,year,building,singleMonth,residential,evEnabled:evOn,cars:Number(read("cars"))||1,charging,estimated:usingEstimate||read("evQuality")==="estimate",excludingCharging,benchmark,missingReference:!target,systems:data.getAll("systems").map(String),grade:read("grade"),temp:read("temp"),monthlyTemps:monthNames.map((_,i)=>read("temp"+i)),compare:read("previous") ? compareEnergy(metrics.kwh,previous) : null});
  }
  return <section id="energikalkulator" aria-labelledby="energy-title" className="border-y border-[var(--line)] bg-[var(--paper-deep)] py-14 scroll-mt-28 sm:py-20">
    <div className="site-shell">
      <p className="eyebrow">Gratis forbrukssjekk</p>
      <h2 id="energy-title" className="section-title mt-4">Energikalkulator for bygg</h2>
      <p className="mt-5 max-w-2xl text-lg text-[var(--ink-soft)]">Se hvor mye strøm boligen eller næringsbygget bruker per kvadratmeter. Legg inn årsforbruket, tolv måneder eller bare én måned.</p>
      <div className="mt-8 grid items-start gap-6 lg:grid-cols-2">
        <form onSubmit={submit} onChange={()=>{setResult(null);setError("");}} className="min-w-0 space-y-5 rounded-lg border border-[var(--line)] bg-white p-5 sm:p-7">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block font-semibold">Byggtype<select className={field} name="building" value={buildingType} onChange={(event)=>setBuildingType(event.target.value)}>
              <optgroup label="Bolig">{homes.map(home=><option key={home}>{home}</option>)}</optgroup><optgroup label="Næringsbygg"><option>Kontor</option><option>Butikk uten matvarer</option><option>Butikk med matvarer</option><option>Skole</option><option>Hotell</option><option>Verksted</option><option>Industribygg</option><option>Lager</option><option>Kombinasjonsbygg</option><option>Annet næringsbygg</option></optgroup></select></label>
            <label className="block font-semibold">Oppvarmet bruksareal (m²)<input className={field} name="area" inputMode="decimal" placeholder="f.eks. 1 000" required /></label>
          </div>
          {residential && <fieldset className="rounded border border-[var(--line)] p-4">
            <legend className="px-1 font-bold">Elbillading <span className="font-normal">(valgfritt)</span></legend>
            <label className="flex items-start gap-2 font-semibold"><input type="checkbox" className="mt-1 accent-[var(--green)]" name="ev" checked={evEnabled} onChange={event=>setEvEnabled(event.target.checked)} />Jeg lader elbil på samme strømmåler</label>
            {evEnabled && <div className="mt-3 space-y-3">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block font-semibold">Antall elbiler<input className={field} name="cars" type="number" min="1" step="1" defaultValue="1" required /></label>
                <label className="block font-semibold">Slik vil du oppgi ladingen<select className={field} name="evMethod" value={evMethod} onChange={event=>setEvMethod(event.target.value)}><option value="total">Samlet kWh i perioden</option><option value="estimate">KWh per ladedag × ladedager</option></select></label>
              </div>
              {evMethod==="total" ? <div className="grid gap-4 sm:grid-cols-2">
                <label className="block font-semibold">Lading i valgt periode (kWh)<input key={period} className={field} name="evTotal" inputMode="decimal" placeholder="For alle bilene til sammen" /></label>
                <label className="block font-semibold">Hvor kommer tallet fra?<select className={field} name="evQuality"><option value="estimate">Anslag</option><option value="measured">Målt på laderen</option></select></label>
              </div> : <div className="grid gap-4 sm:grid-cols-2">
                <label className="block font-semibold">Samlet kWh per ladedag<input key={period} className={field} name="evDaily" inputMode="decimal" placeholder="f.eks. 70" /></label>
                <label className="block font-semibold">Ladedager i valgt periode<input key={period} className={field} name="evDays" type="number" min="1" step="1" placeholder="f.eks. 20" /></label>
              </div>}
              <p className="text-sm text-[var(--ink-soft)]">Ta bare med lading på denne måleren; ikke lading på jobb eller hurtiglader. Bruk helst kWh fra laderen, som også får med ladetap.</p>
            </div>}
          </fieldset>}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block font-semibold">Antall oppvarmede etasjer <span className="font-normal">(valgfritt)</span><input className={field} name="floors" type="number" min="1" step="1" placeholder="f.eks. 3" /></label>
            <label className="block font-semibold">Forbruksår<input className={field} name="year" type="number" min="2000" max="2100" defaultValue={latestFullYear} required /></label>
          </div>
          <p className="text-sm text-[var(--ink-soft)]">Bruk samlet oppvarmet areal for alle etasjene som strømtallene gjelder. Ikke gang totalarealet med antall etasjer.</p>
          <label className="block font-bold">Hvilken periode vil du sjekke?
            <select name="period" className={field} value={period} onChange={(event)=>setPeriod(event.target.value)}>
              <option value="annual">Hele året (ett totaltall)</option><option value="monthly">Hele året (måned for måned)</option>
              <optgroup label="Én måned">{monthNames.map((month,index)=><option key={month} value={index}>{month}</option>)}</optgroup>
            </select>
          </label>
          {!monthly ? <div className="grid gap-4">
            <label className="block font-semibold">{single ? "Strømforbruk denne måneden (kWh)" : "Årsforbruk i strøm (kWh)"}<input className={field} key={period} name="annual" inputMode="decimal" placeholder={single ? "f.eks. 18 000" : "f.eks. 200 000"} required /></label></div> :
            <fieldset><legend className="font-semibold">Strømforbruk per måned (kWh)</legend>
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {monthNames.map((m,i)=><label className="min-w-0 text-sm font-semibold" key={m}>{m}<input className={field} name={"month"+i} inputMode="decimal" required /></label>)}
              </div>
              <details className="mt-4"><summary className="cursor-pointer font-semibold">Legg til målte innetemperaturer per måned</summary>
                <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">{monthNames.map((m,i)=><label className="min-w-0 text-sm font-semibold" key={m}>{m} (°C)<input className={field} name={"temp"+i} type="number" min="0" max="45" step="0.1" /></label>)}</div>
              </details>
            </fieldset>}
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
          {!single && <fieldset className="rounded border border-[var(--line)] p-4">
            <legend className="px-1 font-bold">Grunnlag for å sammenligne bygget</legend>
            <label className="block font-semibold">Dekker tallene hele byggets energibruk?
              <select className={field} name="scope" value={scope} onChange={(event)=>setScope(event.target.value)}>
                <option value="">Usikkert / ikke alle tall</option><option value="electricity">Ja, hele bygget bruker bare kjøpt strøm</option><option value="combined">Ja, jeg kan også oppgi annen levert energi</option>
              </select>
            </label>
            {scope==="combined" && <label className="mt-3 block font-semibold">Annen levert energi samme år (kWh)<input className={field} name="other" inputMode="decimal" required placeholder="f.eks. fjernvarme, gass og solstrøm brukt i bygget" /></label>}
            <p className="mt-2 text-sm text-[var(--ink-soft)]">Sammenligningen krever energi for hele bygget, også eventuell fjernvarme eller egen strømproduksjon brukt i bygget.</p>
          </fieldset>}
          <label className="block font-semibold">{single ? "Strømforbruk samme måned året før (kWh)" : "Strømforbruk foregående år (kWh)"}<input className={field} key={period} name="previous" inputMode="decimal" placeholder="Valgfritt" /><span className="mt-1 block text-sm font-normal text-[var(--ink-soft)]">Bruk samme areal, målere og avgrensning for begge år.</span></label>
          <button className="button-primary" type="submit" disabled={!hydrated}>Beregn strømforbruk</button>
          {error && <p role="alert" className="font-semibold text-red-800">{error}</p>}
          <p className="text-sm text-[var(--ink-soft)]">Tallene regnes ut i nettleseren og sendes ikke inn.</p>
        </form>
        <div className="min-w-0 rounded-lg border border-[var(--line)] bg-white p-5 sm:p-7" aria-live="polite">
          <h3 className="text-2xl font-extrabold tracking-tight">{result ? result.building+" · "+(result.singleMonth===null ? "" : monthNames[result.singleMonth]+" ")+result.year : "Dette får du svar på"}</h3>
          {!result ? <><ul className="mt-4 list-disc space-y-2 pl-5 text-[var(--ink-soft)]"><li>Strømforbruk per m² og gjennomsnittlig strømforbruk uttrykt i W/m².</li><li>Månedsoversikt hvis du fyller inn alle tolv månedene.</li><li>Lavt, rundt referansen eller høyt forbruk for byggtypen, når vi har sammenlignbare tall.</li><li>Endring fra året før, hvis du legger inn fjorårets strømtall.</li><li>Oppgir du energikarakter fra energiattesten, vises den separat, uten fargeskala.</li></ul><p className="mt-6 text-sm text-[var(--ink-soft)]">Dette er en forbrukssjekk, ikke en energiattest eller en beregning av varmetap.</p></> :
            <div className="mt-4 space-y-5">
              <dl className="grid gap-3 sm:grid-cols-2">
                <div className={card}><dt className="text-sm">Strøm per kvadratmeter</dt><dd className="mt-1 text-2xl font-extrabold">{num.format(result.perArea)} <span className="text-sm">kWh/m² {result.singleMonth===null ? "per år" : "denne måneden"}</span></dd></div>
                <div className={card}><dt className="text-sm">Gjennomsnittlig effekt</dt><dd className="mt-1 text-2xl font-extrabold">{num.format(result.average)} <span className="text-sm">W/m²</span></dd></div>
              </dl>
              {result.excludingCharging && <div className={card}>
                <h4 className="text-lg font-extrabold">Strøm til boligen uten elbillading</h4>
                <p>{num.format(result.excludingCharging.kwh)} kWh · {num.format(result.excludingCharging.perArea)} kWh/m² {result.singleMonth===null ? "per år" : "denne måneden"} · {num.format(result.excludingCharging.average)} W/m² i snitt</p>
                <p className="mt-1 text-sm text-[var(--ink-soft)]">{num.format(result.charging ?? 0)} kWh {result.estimated ? "(anslått)" : "(målt)"} er trukket fra for {result.cars} {result.cars===1 ? "elbil" : "elbiler"}.</p>
              </div>}
              {result.evEnabled && result.charging===null && <p className="text-sm text-[var(--ink-soft)]">Elbillading er ikke trukket fra fordi det ikke er oppgitt noe ladetall.</p>}
              <p className="text-sm text-[var(--ink-soft)]">Målt strøm totalt: {num.format(result.kwh)} kWh strøm.{result.temp && " Oppgitt temperatur i brukstiden: "+num.format(Number(result.temp))+" °C."} Gjennomsnittlig effekt er ikke effekttoppen eller byggets varmetap. Fjernvarme og annen energi er ikke med i strømtallet.</p>
              {result.singleMonth!==null ? <div className={card}><h4 className="font-bold">Månedsforbruk</h4>
                <p className="text-sm text-[var(--ink-soft)]">Én måned kan ikke vurderes mot en årsreferanse. {result.compare ? "Fargene nedenfor sammenligner samme måned i de to årene." : "Oppgi samme måned året før hvis du vil se endringen i farger."}</p></div> : result.benchmark ? <div className={card}>
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-soft)]">Forbrukssammenligning, ikke energimerke</p><h4 className="text-lg font-extrabold">{result.benchmark.change < -5 ? "Lavere energibruk enn referansen" : result.benchmark.change > 5 ? "Høyere energibruk enn referansen" : "Energibruk rundt referansen"}</h4>
                <p className="mt-1">{num.format(result.benchmark.value)} mot {num.format(result.benchmark.reference)} kWh/m² per år for byggtypen.</p>
                <Scale selected={result.benchmark.level} /><div className="flex justify-between text-xs"><span>Under referansen</span><span>Nær referansen</span><span>Over referansen</span></div>
                <p className="mt-2 text-xs text-[var(--ink-soft)]">Veiledende sammenligning mot <a className="underline" href={referenceUrl}>ZEN-rapport 50 (2023), norsk 2020-referanse</a>. Ikke korrigert for vær, driftstid eller bruk. Fargene viser avvik fra referansen, ikke tilstand eller offisiell energikarakter.</p>
              </div> : <div className={card}><h4 className="font-bold">Ingen vurdering mot andre bygg</h4><p className="text-sm text-[var(--ink-soft)]">{result.missingReference ? "Vi har ikke et sammenlignbart referansetall for denne byggtypen." : "Vi trenger tall for hele byggets energibruk for å vise om forbruket er lavt eller høyt for byggtypen."}</p></div>}
              {result.compare && <div className={card}><h4 className="font-bold">Sammenlignet med {result.singleMonth!==null ? monthNames[result.singleMonth].toLowerCase()+" " : ""}{result.year-1}</h4>
                <p>{Math.abs(result.compare.change)<0.05 ? "Omtrent uendret strømforbruk" : num.format(Math.abs(result.compare.change))+" % "+(result.compare.change<0 ? "lavere" : "høyere")+" strømforbruk"}</p>
                <Scale selected={result.compare.level} /><div className="flex justify-between text-xs"><span>Lavere forbruk</span><span>Lite endring</span><span>Høyere forbruk</span></div>
                <p className="mt-2 text-xs text-[var(--ink-soft)]">{result.excludingCharging ? "Sammenligningen bruker målt strøm før fratrekk for elbil i begge perioder. " : ""}Ikke korrigert for utetemperatur, brukstid eller endringer i bygget.</p></div>}
              {result.grade && <div className={card}><h4 className="font-bold">Energikarakter: {result.grade}</h4><p className="mt-1 text-xs text-[var(--ink-soft)]">Oppgitt fra energiattesten. Dette står separat fra forbrukssammenligningen.</p></div>}
              {result.months.length>0 && <div className={card}><h4 className="font-bold">Forbruk måned for måned</h4>{result.excludingCharging && <p className="text-xs text-[var(--ink-soft)]">Tabellen viser målt strøm før fratrekk for elbil.</p>}
                <table className="mt-2 w-full text-left text-sm"><thead><tr><th scope="col">Måned</th><th scope="col" className="text-right">kWh</th><th scope="col" className="text-right">W/m²</th>{result.monthlyTemps.some(Boolean)&&<th scope="col" className="text-right">Inne °C</th>}</tr></thead><tbody>
                {result.months.map((m,i)=><tr key={m.name} className="border-t border-[var(--line)]"><th scope="row" className="py-1 font-normal">{m.name}</th><td className="text-right">{num.format(m.kwh)}</td><td className="text-right">{num.format(m.average)}</td>{result.monthlyTemps.some(Boolean)&&<td className="text-right">{result.monthlyTemps[i] ? num.format(Number(result.monthlyTemps[i])) : "–"}</td>}</tr>)}
                </tbody></table></div>}
              {result.systems.length>0 && <div className={card}><h4 className="font-bold">Oppgitt varme og kjøling</h4>
                <p className="mt-1 text-sm text-[var(--ink-soft)]">{systems.filter(({id})=>result.systems.includes(id)).map(({label})=>label).join(" · ")}</p></div>}
              <div><p className="mb-3 text-sm text-[var(--ink-soft)]">Ønsker du en faglig vurdering av bygget? Service Leverandøren kan gå gjennom forbruket og anlegget sammen med deg.</p>
                <Link className="button-primary" href="/kontakt">Be om en innledende energivurdering</Link></div>
            </div>}
        </div>
      </div>
    </div>
  </section>;
}

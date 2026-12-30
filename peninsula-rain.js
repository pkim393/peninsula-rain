// Peninsula Rain: a Home Screen and Lock Screen widget for the free Scriptable app.
// Tap the widget to see today's rain by time of day. That page also has the other days and places.
// The place picked there is saved, and the widget follows it. To give one widget a place of its own, long-press it,
// tap Edit Widget, and type a place below into Parameter.
// For the three models side by side on a large widget, type Advanced, or San Jose, Advanced.
// Personal, noncommercial use. Weather data by Open-Meteo.com (CC BY 4.0), from ECMWF and Google.
// Google v2 is WeatherNext 2. The free feed has only the average of WeatherNext 3, so no rain chance.
// Copyright 2024-6 Google LLC. By using this information, you agree to the Terms of Use found at
// https://storage.googleapis.com/weathernext-public/terms-of-use.pdf
// Changes made: members are totalled by day into an average and a rain chance, those are corrected
// for past misses, and Google's are blended with the two ECMWF models'.
//
// A day runs from 10 PM to 10 PM (11 PM to 11 PM in summer), because the models' 6-hour blocks end
// there. Splitting the block that crosses midnight would count tomorrow's early rain as today's.
// Rain math follows the Peninsula Weather app: each ensemble member is totalled over the day first,
// then averaged. Rain chance starts as the share of members with 0.01 in or more. Whole days are then
// corrected for how past forecasts turned out. The main view blends the three models' results by weight.
//
// The day view shows the next day or so by the hour, from the National Weather Service's National Blend
// of Models. The rest of today is added up from those hours too, because the three models' 6-hour blocks
// can't tell how much of their rain has already fallen. Every other day is the 3-model blend.

// The same file also runs the browser version: index.html stands in for the parts of Scriptable that the page
// needs, then loads this file. There, config.runsInBrowser is set and no widget is drawn.

// For every new version, raise VERSION by one. Phones compare it with the file at UPDATE_URL.
const VERSION = 23
const ON_WEB = !!config.runsInBrowser
const UPDATE_URL = "https://raw.githubusercontent.com/pkim393/peninsula-rain/main/peninsula-rain.js" // where the newest copy of this file is; empty hides the update button
const FLOOD_URL = "https://raw.githubusercontent.com/pkim393/peninsula-rain/data/flooding.json" // written by flooding/update.py, 4 times a day
const LAST_LINE = "// End of Peninsula Rain" // a download without it was cut off
const DEFAULT_PLACE = "San Mateo" // until one is picked on the page
const PLACES = {
  "SF east, Caltrain": [37.7765, -122.3946], // 4th and King, by Mission Bay
  "SF west, de Young": [37.7715, -122.4687], // Golden Gate Park, by the Inner Sunset
  "SFO airport": [37.619, -122.375],
  "San Mateo": [37.56, -122.32],
  "Redwood City": [37.485, -122.236],
  "Menlo Park": [37.453, -122.182],
  "Sunnyvale": [37.3688, -122.0363], // a point in SJC's model cell, so its correction applies
  "SJC airport": [37.3639, -121.9289],
  // Not in the page's list, but they work in Parameter.
  "San Francisco": [37.768, -122.388],
  "Palo Alto": [37.442, -122.143],
  "San Jose": [37.335, -121.89],
}
const LISTED = Object.keys(PLACES).slice(0, 8)
// Other names Parameter takes.
const ALSO = {
  "sfo": "SFO airport", "sjc": "SJC airport",
  "sf east": "SF east, Caltrain", "caltrain": "SF east, Caltrain", "mission bay": "SF east, Caltrain", "94107": "SF east, Caltrain",
  "sf west": "SF west, de Young", "de young": "SF west, de Young", "inner sunset": "SF west, de Young", "94118": "SF west, de Young",
}
// Where the three models are read, if not at the place itself. They are too coarse to tell San Francisco's
// sides apart, and at the de Young's height the feed would switch Euro to a cell in Marin.
const MODELS_AT = { "SF west, de Young": "SF east, Caltrain" }
// Columns, left to right.
const MODELS = [
  { id: "ecmwf_ifs025_ensemble", label: "Euro", stepHours: 3, weight: 0.25 },
  { id: "ecmwf_aifs025_ensemble", label: "Euro AI", stepHours: 6, weight: 0.5 },
  { id: "google_weathernext2_ensemble", label: "Google v2", stepHours: 6, weight: 0.25, blendOnly: ON_WEB },
]
// blendOnly: Google's terms let anyone see results its data can't be read back from, like the blend, but its own
// numbers only go to people you know. So the public page has no Google column and never shows Google alone.
// Weights: over Nov 2025 to Dec 2026, two parts Euro AI to one part Euro missed less than an even split.
// Google has no past forecasts to test yet, so it gets the smaller share.

// The correction, fitted on past forecasts for whole days, 1 to 8 days ahead, against airport and downtown
// gauges. Google borrows the Euro AI numbers, untested. The Mac app holds the same numbers.
const EURO_AI_FIT = {
  base: -0.4944, odds: 0.9914, oddsLater: 0.0217, later: 0.546,
  gauge: { sf: 0, sfo: -0.472, sanJose: -0.9769 }, sanJoseAmount: 0.656,
}
const FITS = {
  ecmwf_ifs025_ensemble: {
    base: -0.6478, odds: 0.9597, oddsLater: -0.0096, later: 0.6365,
    gauge: { sf: 0, sfo: -0.3349, sanJose: -0.886 }, sanJoseAmount: 0.59,
  },
  ecmwf_aifs025_ensemble: EURO_AI_FIT,
  google_weathernext2_ensemble: EURO_AI_FIT,
}
// The gauge each place is corrected against. The others share SFO's model cell. Sunnyvale has no gauge in the
// fit, but it gets as much rain a year as SJC (13.5 in at Moffett Field and at SJC, 1991 to 2020).
const GAUGES = {
  "SF east, Caltrain": "sf", "SF west, de Young": "sf", "San Francisco": "sf",
   "Sunnyvale": "sanJose", "SJC airport": "sanJose", "San Jose": "sanJose",
}
const GOOGLE_TERMS = "https://storage.googleapis.com/weathernext-public/terms-of-use.pdf"
const CREDITS = "Weather data by Open-Meteo.com (CC BY 4.0), from ECMWF, Google WeatherNext 2 and, for the hours, " +
  "the National Weather Service's National Blend of Models. " +
  "Totals, averages, corrections, rain chances and the blend are worked out here.\n\n" +
  "© 2024-6 Google LLC, whose machine learning models were used to create the experimental data made " +
  "available under the following licence terms " + GOOGLE_TERMS + ". This data is intended for " +
  "experimental modelling only and is not intended, validated, or approved for real world use.\n\n" +
  "By using this information, you agree to the Terms of Use found at " + GOOGLE_TERMS + "\n\n" +
  "Not an official forecast. For warnings, use weather.gov."
const ZONE = "America/Los_Angeles"
const HOUR = 3600000
const BLOCK = 6 * HOUR
const MOST_OF_A_DAY = 18 * HOUR // a shorter "rest of today" keeps the raw chance
const REUSE = config.runsInWidget ? HOUR : HOUR / 4 // a saved forecast younger than this is used as it is, on the page a newer one
const JUST_NOW = HOUR / 60 // the same, after a tap on Refresh
const TOO_OLD = 48 * HOUR // an older one is not shown at all
const FLOOD_WORTH_A_LINE = 0.25 // the chance of road flooding that also gets a line at the top of the page
const HOURLY_MODEL = "ncep_nbm_conus"
// Each run has true hourly values for at least 35 hours, then 6-hour totals spread evenly over the hours.
// One hour less, because the run time can update a little before the values do.
const HOURLY_REACH = 34 * HOUR
const HOURLY_TOO_OLD = 6 * HOUR // a new run comes every hour
// How far the remaining hours count as separate chances of rain: 0 is the highest hour alone, 1 is fully
// separate. Fitted on past forecasts against hourly rain gauges in San Francisco, SFO and San Jose.
const SEPARATE = 0.57
const WET_MM = 0.254 // 0.01 in
const NOISE_MM = -0.5 // the feed has rare values like -0.1; anything lower is bad data

const WHITE = new Color("#FFFFFF")
const SOFT = new Color("#B4C4DA")
const BLUE = new Color("#62B0F5")
const YELLOW = new Color("#FFD27A")
const TRACK = new Color("#FFFFFF", 0.14)

// The more rain, the bluer. The square root spreads light amounts apart, where most of them are.
// A day people remember as wet and windy: this much rain in inches and this strong a gust in mph, measured at SFO.
const STORM = { rain: 0.5, gust: 40 }
// Differences too small to mention, in inches, as a ratio and in mph. Forecasts move this much all the time.
const SAME = { inches: 0.2, ratio: 1.4, gust: 8 }
const HISTORY = 90 * HOUR // how long this phone remembers its own forecasts, to say how they changed
const WINDY = 30 // gusts in mph that blow rain sideways, a first guess
const HEAVY_HOUR = 0.25 // inches in an hour that get the full blue, or a full bar
const HEAVY_DAY = 1.5 // the same for a whole day
const wetness = (inches, heavy) => Math.sqrt(Math.min(1, inches / heavy))
const PLAIN = "#1A1A1D" // no rain to measure

function shade(stops, t) {
  const at = t * (stops.length - 1)
  const i = Math.min(Math.floor(at), stops.length - 2)
  const part = (hex, k) => parseInt(hex.slice(1 + 2 * k, 3 + 2 * k), 16)
  return "#" + [0, 1, 2].map(k => {
    const c = part(stops[i], k) + (part(stops[i + 1], k) - part(stops[i], k)) * (at - i)
    return Math.round(c).toString(16).padStart(2, "0")
  }).join("")
}

// Boxes and day buttons, dark enough for white text on every shade.
const boxColor = (r, heavy) => (!r || r.inches < 0.005 ? PLAIN : shade(["#1D4273", "#1B57A8", "#1668DC"], wetness(r.inches, heavy)))
// How far across its row an hour's rain reaches, in percent. A 6-hour block goes by its average hour.
const barWidth = (r, size) => (!r || r.inches < 0.005 ? 0 : Math.round(Math.max(3, Math.min(100, (r.inches / (size / HOUR) / HEAVY_HOUR) * 100))))
// The widget's bars, bright enough to stand out from their track.
const barColor = r => new Color(shade(["#C3D6EA", "#7DB4F0", "#2A84FF"], wetness(r.inches, HEAVY_DAY)))

// ---------- Time ----------

function localParts(ms) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: ZONE, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric", second: "numeric",
  })
  const p = {}
  for (const x of f.formatToParts(new Date(ms))) p[x.type] = Number(x.value)
  return p
}

function localMidnight(year, month, day) {
  const wall = Date.UTC(year, month - 1, day)
  const offset = ms => {
    const p = localParts(ms)
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms
  }
  const guess = wall - offset(wall)
  return wall - offset(guess)
}

// The day under way from now on, then whole days. Each ends at the last 6-hour block edge by local
// midnight. After 10 PM the first one is tomorrow, so only its own date can call it "Today".
function dayWindows(now, count) {
  const p = localParts(now)
  const end = i => Math.floor(localMidnight(p.year, p.month, p.day + i + 1) / BLOCK) * BLOCK
  const from = now < end(0) ? 0 : 1
  const days = []
  for (let i = from; i < from + count; i++) {
    const noon = new Date(Date.UTC(p.year, p.month - 1, p.day + i, 12))
    const name = noon.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })
    days.push({
      name,
      label: i === 0 ? "Today" : name,
      date: noon.toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "2-digit", timeZone: "UTC" }),
      key: noon.toISOString().slice(0, 10),
      ahead: i + 1,
      start: i === from ? now : end(i - 1),
      end: end(i),
    })
  }
  return days
}

// ---------- Rain ----------

// Each value covers the stepHours before its time. One that crosses a window's edge counts in proportion.
// A member with a gap in the window is left out, never counted as dry.
function rainIn(hourly, stepHours, start, end) {
  const step = stepHours * HOUR
  const totals = []
  for (const [key, values] of Object.entries(hourly)) {
    if (!/^precipitation(_member\d+)?$/.test(key)) continue
    let sum = 0
    let covered = 0
    hourly.time.forEach((t, i) => {
      const overlap = Math.min(t * 1000, end) - Math.max(t * 1000 - step, start)
      if (overlap <= 0 || values[i] === null || values[i] === undefined) return
      covered += overlap
      sum += Math.max(0, values[i]) * (overlap / step)
    })
    if (Math.abs(covered - (end - start)) < 1000) totals.push(sum)
  }
  if (!totals.length) return null
  return {
    inches: totals.reduce((a, b) => a + b, 0) / totals.length / 25.4,
    chance: totals.filter(t => t >= WET_MM - 1e-9).length / totals.length,
    members: totals.length,
  }
}

// SJC's model cell sits toward the mountains and reads too wet, so its amounts are scaled down.
function scaled(r, model, place) {
  return r && { ...r, inches: r.inches * (GAUGES[place] === "sanJose" ? FITS[model.id].sanJoseAmount : 1) }
}

// One model's day: amounts scaled where needed, and the chance corrected if most of the day is left.
function dayRain(hourly, model, place, day) {
  const r = scaled(rainIn(hourly, model.stepHours, day.start, day.end), model, place)
  if (!r || day.end - day.start < MOST_OF_A_DAY) return r
  const fit = FITS[model.id]
  const p = (r.chance * r.members + 0.5) / (r.members + 1) // keeps 0% and 100% finite
  const odds = Math.log(p / (1 - p))
  const late = (Math.min(day.ahead, 8) - 4.5) / 3.5
  const z = fit.base + fit.odds * odds + fit.oddsLater * odds * late + fit.later * late + fit.gauge[GAUGES[place] || "sfo"]
  return { ...r, chance: 1 / (1 + Math.exp(-z)) }
}

// The models' results averaged by weight. A model with no data drops out and the others share its weight.
function blend(rains) {
  let weight = 0
  let inches = 0
  let chance = 0
  if (!rains.some((r, i) => r && !MODELS[i].blendOnly)) return null
  rains.forEach((r, i) => {
    if (!r) return
    weight += MODELS[i].weight
    inches += MODELS[i].weight * r.inches
    chance += MODELS[i].weight * r.chance
  })
  return weight ? { inches: inches / weight, chance: chance / weight } : null
}

function check(data) {
  const h = data.hourly
  const keys = Object.keys(h || {}).filter(k => k.startsWith("precipitation"))
  if (!keys.length || !h.time.length) throw new Error("no rain data")
  if (data.hourly_units.precipitation !== "mm") throw new Error("unexpected units")
  if (keys.some(k => h[k].some(v => v !== null && v < NOISE_MM))) throw new Error("impossible rain amount")
}

// ---------- The picked place ----------

const pickPath = () => FileManager.local().joinPath(FileManager.local().documentsDirectory(), "peninsula-rain-place.txt")

// The place last picked on the page, or null.
function pickedPlace() {
  try {
    const files = FileManager.local()
    const place = files.fileExists(pickPath()) ? files.readString(pickPath()) : null
    return Object.keys(PLACES).includes(place) ? place : null
  } catch (e) {
    console.log(e)
    return null
  }
}

// ---------- Loading ----------

async function loadModel(model, place, now, reuse) {
  const files = FileManager.local()
  const path = files.joinPath(files.documentsDirectory(), `peninsula-rain-${place}-${model.id}.json`)
  let saved = null
  try {
    if (files.fileExists(path)) saved = JSON.parse(files.readString(path))
  } catch (e) {
    saved = null
  }
  if (saved && now - saved.at < reuse) return saved
  try {
    const [lat, lon] = PLACES[MODELS_AT[place] || place]
    const request = new Request(
      "https://ensemble-api.open-meteo.com/v1/ensemble?latitude=" + lat + "&longitude=" + lon +
      "&models=" + model.id + "&hourly=precipitation&temporal_resolution=native" +
      "&forecast_days=16&timezone=GMT&timeformat=unixtime")
    request.timeoutInterval = 12
    const data = await request.loadJSON()
    check(data)
    const fresh = { at: now, hourly: data.hourly }
    files.writeString(path, JSON.stringify(fresh))
    return fresh
  } catch (e) {
    console.log(model.label + ": " + e)
    return saved && now - saved.at < TOO_OLD ? saved : null
  }
}

// The Weather Service's hourly forecast: rain by the start of each hour, up to where the hourly detail
// ends. Null if it is missing, broken or old, and the day view then shows 6-hour blocks.
async function loadHours(place, now, reuse) {
  const files = FileManager.local()
  const path = files.joinPath(files.documentsDirectory(), `peninsula-rain-${place}-hours.json`)
  const [lat, lon] = PLACES[place]
  // Kept with the saved copy, so one from a version that asked for less is never taken for a full one.
  const asked = "v1/forecast?latitude=" + lat + "&longitude=" + lon + "&models=" + HOURLY_MODEL +
    "&hourly=precipitation,precipitation_probability,wind_speed_10m,wind_gusts_10m&wind_speed_unit=mph&past_days=1&forecast_days=5&timezone=GMT&timeformat=unixtime"
  let saved = null
  try {
    if (files.fileExists(path)) saved = JSON.parse(files.readString(path))
  } catch (e) {
    saved = null
  }
  if (!saved || now - saved.at >= reuse || saved.asked !== asked) {
    try {
      const get = path => {
        const request = new Request("https://api.open-meteo.com/" + path)
        request.timeoutInterval = 8
        return request.loadJSON()
      }
      // The run time comes first, so newer values can only be paired with an older run time.
      const run = (await get("data/" + HOURLY_MODEL + "/static/meta.json")).last_run_initialisation_time * 1000
      if (!(run > 0)) throw new Error("no run time")
      const data = await get(asked)
      check(data)
      if (data.hourly.precipitation_probability.some(v => v > 100)) throw new Error("impossible chance")
      // Rain counts even without wind, but wind in another unit would mislead.
      for (const k of ["wind_speed_10m", "wind_gusts_10m"]) if (!data.hourly[k] || !["mp/h", "mph"].includes(data.hourly_units[k])) data.hourly[k] = []
      saved = { at: now, asked, run, hourly: data.hourly }
      files.writeString(path, JSON.stringify(saved))
    } catch (e) {
      console.log("Hourly: " + e)
    }
  }
  if (!saved || now - saved.run > HOURLY_TOO_OLD) return null
  // Rain is a total for the hour up to each time, wind is for the time itself: take the stronger end of the hour.
  const gusts = saved.hourly.wind_gusts_10m || []
  const steady = saved.hourly.wind_speed_10m || []
  const strongest = (wind, i) => {
    const known = [wind[i - 1], wind[i]].filter(v => typeof v === "number" && v >= 0 && v < 200)
    return known.length ? Math.round(Math.max(...known)) : null
  }
  const rain = {}
  saved.hourly.time.forEach((t, i) => {
    const mm = saved.hourly.precipitation[i]
    const chance = saved.hourly.precipitation_probability[i]
    if (t * 1000 > saved.run + HOURLY_REACH || typeof mm !== "number" || typeof chance !== "number") return
    rain[t * 1000 - HOUR] = { inches: Math.max(0, mm) / 25.4, chance: chance / 100, wind: strongest(steady, i), gust: strongest(gusts, i) }
  })
  // The strongest gust between two times, also past the hourly detail. Null unless the forecast covers all of it.
  const topGust = (from, to) => {
    const known = saved.hourly.time.map((t, i) => [t * 1000, gusts[i]]).filter(([t, v]) => t >= from && t <= to && typeof v === "number" && v >= 0 && v < 200)
    return known.length && known.length >= (to - from) / HOUR ? Math.round(Math.max(...known.map(k => k[1]))) : null
  }
  return { run: saved.run, rain, topGust }
}

// What is left of today, from the hour under way to the day's end. Null unless every hour is there.
function restOfToday(day, now, hours) {
  if (!hours || day.label !== "Today") return null
  const left = []
  for (let h = Math.floor(now / HOUR) * HOUR; h < day.end; h += HOUR) left.push(hours.rain[h])
  if (!left.length || left.some(r => !r)) return null
  const chances = left.map(r => r.chance).sort((a, b) => b - a)
  // One wet hour makes the next likelier, so the hours are not independent, nor is the highest one enough.
  const dry = chances.slice(1).reduce((a, c) => a * Math.max(1 - c, 0.001) ** SEPARATE, 1 - chances[0])
  return { inches: left.reduce((a, r) => a + r.inches, 0), chance: 1 - dry }
}

// Road flooding chances for 101 and 280, today and tomorrow, with the map to draw them on. They come from another
// place than the forecast and are worked out for whole counties, not the picked place. Null if missing or broken.
async function loadFlooding(now, reuse) {
  const files = FileManager.local()
  const path = files.joinPath(files.documentsDirectory(), "peninsula-rain-flooding.json")
  let saved = null
  try {
    if (files.fileExists(path)) saved = JSON.parse(files.readString(path))
  } catch (e) {
    saved = null
  }
  if (saved && now - saved.at < reuse) return saved.data
  try {
    const request = new Request(FLOOD_URL)
    request.timeoutInterval = 8
    const data = await request.loadJSON()
    const chance = p => typeof p === "number" && p >= 0 && p <= 1
    const good = data.run && data.map.miles.length > 50 && data.days.length && data.days.every(d =>
      d.start && d.end && d.p.length === data.map.miles.length && d.p.every(chance) && Object.values(d.areas).every(chance))
    if (!good) throw new Error("not flooding chances")
    files.writeString(path, JSON.stringify({ at: now, data }))
    return data
  } catch (e) {
    console.log("Flooding: " + e)
    return saved && saved.data
  }
}

// Flood reports to the highway patrol, only for someone whose own computer saves them to Scriptable's iCloud folder.
// Everyone else has no such file, and gets null and no section. The file never leaves that person's iCloud.
async function loadReports(now) {
  if (ON_WEB) return null
  try {
    const files = FileManager.iCloud()
    const path = files.joinPath(files.documentsDirectory(), "flood-reports.json")
    if (!files.fileExists(path)) return null
    // iCloud may still have to fetch it. Offline that could wait for good, so give it 4 seconds.
    await new Promise(done => {
      const timer = Timer.schedule(4000, false, done)
      const go = () => { timer.invalidate(); done() }
      files.downloadFileFromiCloud(path).then(go, go)
    })
    const { version, checked, reports } = JSON.parse(files.readString(path))
    if (version !== 1 || !(Date.parse(checked) > 0) || !Array.isArray(reports)) throw new Error("not flood reports")
    const text = t => (typeof t === "string" ? t.slice(0, 200) : "")
    const kept = reports.filter(Boolean).map(x => ({ at: Date.parse(x.at), last: Date.parse(x.last || x.at), count: x.count, where: text(x.where), what: text(x.what) }))
      .filter(x => x.at > 0 && x.last > now - 7 * 24 * HOUR && x.last < now + HOUR && x.where)
    return { checked: Date.parse(checked), reports: kept.sort((a, b) => b.last - a.last).slice(0, 300) }
  } catch (e) {
    console.log("Flood reports: " + e)
    return null
  }
}

// This phone's own earlier forecasts for a place, oldest first, with today's added at most every 6 hours.
function remember(place, now, days, hours) {
  try {
    const files = FileManager.local()
    const path = files.joinPath(files.documentsDirectory(), `peninsula-rain-${place}-past.json`)
    let past = []
    try {
      if (files.fileExists(path)) past = JSON.parse(files.readString(path)).filter(p => p.at <= now && now - p.at < HISTORY && p.days)
    } catch (e) {
      past = []
    }
    const newest = past[past.length - 1]
    if (newest && now - newest.at < 6 * HOUR) return past
    const seen = {}
    // The day under way loses hours as it passes, so only whole days are kept.
    for (const d of days.slice(0, 6)) if (d.start > now && d.blend) seen[d.key] = { inches: Math.round(d.blend.inches * 1000) / 1000, gust: hours && hours.topGust(d.start, d.end) }
    files.writeString(path, JSON.stringify([...past, { at: now, days: seen }]))
    return past
  } catch (e) {
    console.log("Past forecasts: " + e)
    return []
  }
}

// Rain and the strongest gust measured each day at an airport, this month and last, as { "2026-12-26": { inches, gust } }.
async function loadMeasured(station, now, reuse) {
  const files = FileManager.local()
  const path = files.joinPath(files.documentsDirectory(), `peninsula-rain-measured-${station}.json`)
  let saved = null
  try {
    if (files.fileExists(path)) saved = JSON.parse(files.readString(path))
  } catch (e) {
    saved = null
  }
  if (saved && now - saved.at < reuse) return saved.days
  try {
    const { year, month } = localParts(now)
    const get = (y, m) => {
      const request = new Request("https://mesonet.agron.iastate.edu/api/1/daily.json?station=" + station + "&network=CA_ASOS&year=" + y + "&month=" + m)
      request.timeoutInterval = 5
      return request.loadJSON()
    }
    const months = await Promise.all([month > 1 ? get(year, month - 1) : get(year - 1, 12), get(year, month)])
    const days = {}
    for (const x of months.flatMap(m => m.data)) {
      const inches = typeof x.precip === "number" && x.precip >= 0 && x.precip < 20 ? x.precip : null
      const gust = typeof x.max_gust === "number" && x.max_gust >= 0 && x.max_gust < 150 ? Math.round(x.max_gust * 1.15078) : null // from knots
      if (/^\d{4}-\d\d-\d\d$/.test(x.date) && (inches !== null || gust !== null)) days[x.date] = { inches, gust }
    }
    files.writeString(path, JSON.stringify({ at: now, days }))
    return days
  } catch (e) {
    console.log("Measured: " + e)
    return saved && now - saved.at < 3 * HOUR ? saved.days : null
  }
}

// Rain by weather radar at a place, for days that run 10 PM to 10 PM like the page's, as { "2026-12-26": 1.31 } in inches.
// Today's grows as it falls. The two airports' gauges are not used: one gauge can catch a burst that missed the city.
async function loadRadar(place, first, today, now, reuse) {
  const files = FileManager.local()
  const path = files.joinPath(files.documentsDirectory(), `peninsula-rain-${place}-radar.json`)
  let saved = null
  try {
    if (files.fileExists(path)) saved = JSON.parse(files.readString(path))
  } catch (e) {
    saved = null
  }
  if (saved && now - saved.at < reuse) return saved.days
  try {
    const get = part => {
      const request = new Request("https://mesonet.agron.iastate.edu/iemre/" + part + "/" + PLACES[place].join("/") + "/json")
      request.timeoutInterval = 8
      return request.loadJSON()
    }
    const [past, current] = await Promise.all([get("multiday/" + first + "/" + today), get("daily/" + today)])
    const days = {}
    const keep = (k, v) => { if (typeof v === "number" && v >= 0 && v < 20) days[k] = v }
    for (const x of past.data) keep(x.date, x.mrms_precip_in)
    keep(today, current.data[0] && current.data[0].mrms_precip_in)
    files.writeString(path, JSON.stringify({ at: now, days }))
    return days
  } catch (e) {
    console.log("Radar: " + e)
    return saved && now - saved.at < 3 * HOUR ? saved.days : null
  }
}

// The strongest gust at a place in a past stretch, from the newest run at each hour of the same feed as the forecast,
// so the two can be compared. Null if any of it is missing.
async function pastGust(place, from, to) {
  const files = FileManager.local()
  const path = files.joinPath(files.documentsDirectory(), `peninsula-rain-${place}-storm.json`)
  try {
    if (files.fileExists(path)) {
      const saved = JSON.parse(files.readString(path))
      if (saved.from === from) return saved.gust
    }
  } catch (e) {
    console.log("Storm: " + e)
  }
  try {
    const [lat, lon] = PLACES[place]
    const date = ms => new Date(ms).toISOString().slice(0, 10)
    const request = new Request("https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon + "&models=" + HOURLY_MODEL +
      "&hourly=wind_gusts_10m&wind_speed_unit=mph&start_date=" + date(from) + "&end_date=" + date(to) + "&timezone=GMT&timeformat=unixtime")
    request.timeoutInterval = 8
    const { hourly, hourly_units } = await request.loadJSON()
    if (!["mp/h", "mph"].includes(hourly_units.wind_gusts_10m)) throw new Error("unexpected units")
    const known = hourly.wind_gusts_10m.filter((v, i) => hourly.time[i] * 1000 >= from && hourly.time[i] * 1000 <= to && typeof v === "number" && v >= 0 && v < 200)
    if (known.length < (to - from) / HOUR) return null
    const gust = Math.round(Math.max(...known))
    files.writeString(path, JSON.stringify({ from, gust }))
    return gust
  } catch (e) {
    console.log("Storm: " + e)
    return null
  }
}

async function loadForecast(place, now, reuse = REUSE) {
  const [hours, ...loaded] = await Promise.all([loadHours(place, now, reuse), ...MODELS.map(m => loadModel(m, place, now, reuse))])
  const days = dayWindows(now, 10).map(d => {
    const rain = loaded.map((f, i) => (f ? dayRain(f.hourly, MODELS[i], place, d) : null))
    const mix = blend(rain)
    const rest = restOfToday(d, now, hours)
    // main is the number shown for the day everywhere.
    return { ...d, rain, blend: mix, rest, main: rest || mix }
  })
  const times = loaded.filter(Boolean).map(f => f.at)
  const missing = MODELS.filter((m, i) => !days.some(d => d.rain[i])).map(m => m.label)
  const past = missing.length ? [] : remember(place, now, days, hours)
  return { place, now, days, hours, loaded, missing, past, ready: days.some(d => d.blend), at: times.length ? Math.min(...times) : null }
}

// ---------- New versions ----------

// The version number of a downloaded copy of this file. Throws unless the copy is whole and can run.
function versionOf(code) {
  const version = /^const VERSION = (\d+)$/m.exec(code)
  if (!/^\/\/ Peninsula Rain:/m.test(code) || !version) throw new Error("not this widget's code")
  if (!code.trimEnd().endsWith("\n" + LAST_LINE)) throw new Error("the download was cut off")
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor
  new AsyncFunction(code) // only reads it through, and throws if the code is broken
  return Number(version[1])
}

async function download() {
  const request = new Request(UPDATE_URL)
  request.timeoutInterval = 8
  const code = await request.loadString()
  if (request.response.statusCode !== 200) throw new Error("the update address answered " + request.response.statusCode)
  return { code, version: versionOf(code) }
}

// Whether a newer version is out. Looks at most every 6 hours, and never gets in the forecast's way.
async function updateWaiting(now) {
  if (!UPDATE_URL || ON_WEB) return false
  const files = FileManager.local()
  const path = files.joinPath(files.documentsDirectory(), "peninsula-rain-newest.json")
  try {
    const saved = files.fileExists(path) ? JSON.parse(files.readString(path)) : null
    if (saved && now - saved.at < 6 * HOUR) return saved.version > VERSION
    const { version } = await download()
    files.writeString(path, JSON.stringify({ at: now, version }))
    return version > VERSION
  } catch (e) {
    console.log("Update check: " + e)
    return false
  }
}

function previousPath() {
  const files = FileManager.local()
  return files.joinPath(files.documentsDirectory(), "peninsula-rain-previous.txt")
}

// Puts new code in this script's own file, after keeping a copy of the old. The place and Advanced
// settings belong to each Home Screen widget, not to this file, so they stay as they are.
function install(code) {
  versionOf(code)
  const local = FileManager.local()
  const files = local.isFileStoredIniCloud(module.filename) ? FileManager.iCloud() : local
  const old = files.readString(module.filename)
  if (!/^\/\/ Peninsula Rain:/m.test(old)) throw new Error("this script's file was not found")
  // Scriptable keeps the script's icon in the first lines of the file.
  const head = /^\/\/ Variables used by Scriptable\.\n(?:\/\/ .*\n){1,2}/
  const next = ((head.exec(old) || [""])[0]) + code.replace(head, "")
  local.writeString(previousPath(), old)
  try {
    files.writeString(module.filename, next)
    if (files.readString(module.filename) !== next) throw new Error("the new version was not saved whole")
  } catch (e) {
    files.writeString(module.filename, old)
    throw e
  }
}

// If the widget itself breaks, a newer or the previous version is still one tap away.
async function rescue(error) {
  console.log(error)
  if (ON_WEB) return config.showProblem("Something went wrong. Reload the page, or try again later.")
  if (config.runsInWidget) {
    Script.setWidget(message("Something went wrong. Tap to fix it."))
    return
  }
  const local = FileManager.local()
  const choices = []
  if (UPDATE_URL) choices.push(["Get the newest version", async () => install((await download()).code)])
  if (local.fileExists(previousPath())) choices.push(["Go back to the last version", async () => install(local.readString(previousPath()))])
  const say = async (title, words, actions) => {
    const a = new Alert()
    a.title = title
    a.message = words
    actions.forEach(x => a.addAction(x[0]))
    a.addCancelAction("Close")
    return actions[await a.presentAlert()]
  }
  const choice = await say("Peninsula Rain has a problem", String(error), choices)
  if (!choice) return
  try {
    await choice[1]()
    await say("Done", "Close this and open the widget again.", [])
  } catch (e) {
    await say("That didn't work", "Nothing was changed: " + e, [])
  }
}

// ---------- Words ----------

const percent = r => (r ? Math.round(r.chance * 100) + "%" : "–")
const amount = r => (!r ? "–" : r.inches < 0.005 ? "0" : r.inches.toFixed(2))

// The wettest day in view. The advanced view gives the spread between the models' averages.
function headline(f, days, advanced) {
  const known = days.filter(d => d.main)
  if (!known.length) return "No forecast"
  const top = known.reduce((a, b) => (b.main.inches > a.main.inches ? b : a))
  if (top.main.inches < 0.05) return "Little or no rain through " + known[known.length - 1].name
  const all = advanced && !top.rest ? top.rain.filter(Boolean).map(r => r.inches) : [top.main.inches]
  const low = Math.min(...all).toFixed(1)
  const high = Math.max(...all).toFixed(1)
  const name = top.label === "Today" ? "Rest of today" : top.name
  return name + " is wettest: " + (low === high ? "about " + high : low + " to " + high) + " in"
}

function clock(ms) {
  return new Date(ms).toLocaleString("en-US", { timeZone: ZONE, weekday: "short", hour: "numeric", minute: "2-digit" })
}

// Rain more likely than not, with gusts strong enough to blow it around.
const windyRain = r => !!r && r.chance >= 0.5 && r.gust !== null && r.gust >= WINDY

// "Windy rain 8 AM–1 PM, gusts 32 mph" for a day's hours still to come, or nothing.
function windLine(f, day, short) {
  const hours = []
  // Today starts now, partway through an hour, so round down after the comparison. rain is kept by whole hours.
  for (let h = Math.floor(Math.max(day.start, f.now) / HOUR) * HOUR; f.hours && h < day.end; h += HOUR) {
    if (windyRain(f.hours.rain[h])) hours.push(h)
  }
  if (!hours.length) return ""
  const gusts = "gusts " + Math.max(...hours.map(h => f.hours.rain[h].gust)) + " mph"
  if (short) return "Windy, " + gusts
  const [from, to] = [hours[0], hours[hours.length - 1] + HOUR]
  if ((to - from) / HOUR > hours.length) return "Windy rain at times, " + gusts
  // A day starts the evening before, so an evening start names its weekday.
  const weekday = new Date(from).toLocaleString("en-US", { timeZone: ZONE, weekday: "short" })
  return "Windy rain " + (weekday === day.name ? "" : weekday + " ") + hourSpan(from, to) + ", " + gusts
}

// ---------- Drawing ----------

function put(where, words, font, color = WHITE) {
  const t = where.addText(words)
  t.font = font
  t.textColor = color
  t.lineLimit = 1
  t.minimumScaleFactor = 0.7
  return t
}

// What a tap opens. A place set in Parameter goes along, because the app can't see Parameter. Without one,
// the page opens on the picked place, even if the widget hasn't caught up with it yet.
function pageLink(f, advanced, own) {
  const run = URLScheme.forRunningScript()
  const parts = own ? ["own=1", "place=" + encodeURIComponent(f.place)] : []
  if (advanced) parts.push("view=advanced")
  return parts.length ? run + (run.includes("?") ? "&" : "?") + parts.join("&") : run
}

// Text in a box of fixed width, so columns line up. iOS keeps at least 8 points for each flexible
// spacer, so a left or right box must be 8 wider than its text. A centered box needs no spacer.
function cell(row, words, width, font, color, align = "center") {
  const box = row.addStack()
  box.size = new Size(width, 0)
  if (align === "right") box.addSpacer()
  put(box, words, font, color)
  if (align === "left") box.addSpacer()
}

// Width inside a medium or large widget, a little under the real one. Widgets can't ask for it.
function innerWidth() {
  const screen = Math.min(Device.screenSize().width, 440)
  return Math.floor(screen * (screen < 414 ? 0.855 : 0.84)) - 28
}

function base() {
  const w = new ListWidget()
  const g = new LinearGradient()
  g.colors = [new Color("#1B3354"), new Color("#0F1C30")]
  g.locations = [0, 1]
  w.backgroundGradient = g
  w.setPadding(14, 14, 12, 14)
  return w
}

function small(f) {
  const w = base()
  const [today, tomorrow] = f.days
  const height = Device.screenSize().height
  const r = today.main
  const t = tomorrow.main
  put(w, f.place, Font.semiboldSystemFont(13))
  put(w, (today.label === "Today" ? "Rest of today " : today.name + " ") + today.date, Font.systemFont(11), SOFT)
  put(w, percent(r), Font.boldSystemFont(height >= 926 ? 30 : 26))
  put(w, r ? "rain, " + amount(r) + " in" : "no data", Font.mediumSystemFont(13), BLUE)
  const windy = windLine(f, today, true)
  if (windy) put(w, windy, Font.semiboldSystemFont(11), YELLOW)
  w.addSpacer()
  // The smallest widgets have no room for tomorrow's date.
  if (height >= 844) put(w, tomorrow.name + " " + tomorrow.date, Font.systemFont(11), SOFT)
  put(w, (height >= 844 ? "" : tomorrow.name + " ") + percent(t) + ", " + amount(t) + " in", Font.semiboldSystemFont(13))
  put(w, (today.rest ? "NWS" : "Blend") + ", Open-Meteo.com", Font.systemFont(9), SOFT)
  return w
}

function title(w, f, right, size = 11) {
  const row = w.addStack()
  put(row, f.place, Font.semiboldSystemFont(f.place.length > 14 ? 11 : 13))
  row.addSpacer()
  put(row, right, Font.systemFont(size), SOFT)
}

function medium(f) {
  const w = base()
  const days = f.days.slice(0, 7)
  title(w, f, "Open-Meteo.com, © 2024-6 Google LLC", 9)
  w.addSpacer(2)
  const second = w.addStack()
  second.centerAlignContent()
  // The bars already show the wettest day, so windy rain takes the headline's place.
  const windy = windLine(f, days[0])
  put(second, windy || headline(f, days), Font.semiboldSystemFont(windy ? 13 : 14), windy ? YELLOW : BLUE)
  second.addSpacer()
  put(second, windy ? "Inches" : days[0].rest ? "Today from NWS" : "3-model blend, inches", Font.systemFont(11), SOFT)
  w.addSpacer()
  // A full bar is the wettest day, or half an inch if every day is lighter than that.
  const top = Math.max(0.5, ...days.map(d => (d.main ? d.main.inches : 0)))
  // Medium widgets are taller on larger iPhones.
  const screen = Device.screenSize().height
  const tall = screen >= 926 ? 40 : screen >= 844 ? 28 : 18
  const wide = Math.floor(innerWidth() / days.length)
  const row = w.addStack()
  days.forEach(d => {
    const r = d.main
    const col = row.addStack()
    col.layoutVertically()
    cell(col, percent(r), wide, Font.semiboldSystemFont(12), WHITE)
    col.addSpacer(3)
    const line = col.addStack()
    line.size = new Size(wide, tall)
    const tube = line.addStack()
    tube.layoutVertically()
    tube.size = new Size(16, tall)
    tube.backgroundColor = TRACK
    tube.cornerRadius = 4
    const filled = r && r.inches >= 0.005 ? Math.max(2, (tall * r.inches) / top) : 0
    if (filled < tall) tube.addSpacer(tall - filled)
    if (filled) {
      const bar = tube.addStack()
      bar.size = new Size(16, filled)
      bar.backgroundColor = barColor(r)
    }
    col.addSpacer(3)
    cell(col, amount(r), wide, Font.systemFont(11), SOFT)
    cell(col, d.label, wide, Font.systemFont(11), WHITE)
    cell(col, d.date, wide, Font.systemFont(9), SOFT)
  })
  return w
}

function largeTop(f, days, advanced) {
  const w = base()
  title(w, f, (f.place.length > 14 ? "Inches" : "Chance and inches") + ", days end " + hourName(days[0].end))
  w.addSpacer(2)
  put(w, headline(f, days, advanced), Font.semiboldSystemFont(15), BLUE)
  const windy = windLine(f, days[0])
  if (windy) put(w, windy, Font.semiboldSystemFont(13), YELLOW)
  w.addSpacer()
  return w
}

function largeEnd(w, f, words) {
  const today = f.days[0]
  const from = today.label !== "Today" ? "" : today.rest ? " Today: NWS hours." : " Today: blend only."
  w.addSpacer()
  put(w, "Loaded " + clock(f.at) + ". Open-Meteo.com." + from, Font.systemFont(10), SOFT)
  const gap = f.missing.length ? "Without " + f.missing.join(" and ") + ", which didn't load." : words
  put(w, "Google © 2024-6 Google LLC, experimental. " + gap, Font.systemFont(9), SOFT)
  return w
}

// The main view: one blended forecast, with a bar for the amount.
function large(f) {
  const days = f.days.slice(0, 8)
  const w = largeTop(f, days, false)
  const inner = innerWidth()
  const less = inner < 325 ? 1 : 0
  const [dayWide, dateWide, chanceWide, amountWide] = [54 - 4 * less, 58 - 2 * less, 54 - 3 * less, 42 - 2 * less]
  const barWide = inner - dayWide - dateWide - chanceWide - amountWide - 10
  // A full bar is the wettest day, or half an inch if every day is lighter than that.
  const top = Math.max(0.5, ...days.map(d => (d.main ? d.main.inches : 0)))
  days.forEach((d, i) => {
    if (i) w.addSpacer()
    const r = d.main
    const row = w.addStack()
    row.centerAlignContent()
    cell(row, d.label, dayWide, Font.semiboldSystemFont(14 - less), WHITE, "left")
    cell(row, d.date, dateWide, Font.systemFont(11 - less), SOFT, "left")
    cell(row, percent(r), chanceWide, Font.semiboldSystemFont(15 - less), WHITE, "right")
    row.addSpacer(10)
    const tube = row.addStack()
    tube.size = new Size(barWide, 12)
    tube.backgroundColor = TRACK
    tube.cornerRadius = 4
    const filled = r && r.inches >= 0.005 ? Math.max(2, (barWide * r.inches) / top) : 0
    if (filled) {
      const bar = tube.addStack()
      bar.size = new Size(filled, 12)
      bar.backgroundColor = barColor(r)
    }
    if (filled < barWide) tube.addSpacer(barWide - filled)
    cell(row, amount(r), amountWide, Font.systemFont(13 - less), WHITE, "right")
  })
  return largeEnd(w, f, "Tap for detail.")
}

// The advanced view: the three models side by side.
function largeAdvanced(f) {
  const days = f.days.slice(0, 8)
  const w = largeTop(f, days, true)
  // One size for every row, small enough that 100% fits. Narrower iPhones get smaller text.
  const inner = innerWidth()
  const less = inner < 325 ? 1 : 0
  const dayWide = 48 - 4 * less
  const dateWide = 47 - 5 * less
  const amountWide = 32 - 2 * less
  const chanceWide = Math.floor((inner - dayWide - dateWide) / MODELS.length) - amountWide
  const head = w.addStack()
  cell(head, " ", dayWide + dateWide, Font.systemFont(11), SOFT)
  for (const m of MODELS) {
    cell(head, m.label, chanceWide + amountWide, Font.semiboldSystemFont(11 - less), SOFT, "right")
  }
  days.forEach(d => {
    w.addSpacer()
    const row = w.addStack()
    row.centerAlignContent()
    cell(row, d.label, dayWide, Font.semiboldSystemFont(13 - less), WHITE, "left")
    cell(row, d.date, dateWide, Font.systemFont(10 - less), SOFT)
    if (d.rest) {
      const wide = (chanceWide + amountWide) * MODELS.length
      cell(row, percent(d.rest) + ", " + amount(d.rest) + " in, Weather Service", wide, Font.semiboldSystemFont(12 - less), WHITE, "right")
      return
    }
    for (const r of d.rain) {
      cell(row, percent(r), chanceWide, Font.semiboldSystemFont(12 - 2 * less), WHITE, "right")
      cell(row, amount(r), amountWide, Font.systemFont(11 - less), SOFT, "right")
    }
  })
  return largeEnd(w, f, "Tap for detail.")
}

function lockScreen(f, family) {
  const w = new ListWidget()
  const r = f.days[0].main
  const t = f.days[1].main
  if (family === "accessoryInline") {
    w.addText("Rain " + percent(r) + ", " + amount(r) + " in")
  } else if (family === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true
    const line = (words, font) => {
      const row = w.addStack()
      row.addSpacer()
      put(row, words, font)
      row.addSpacer()
    }
    line("Rain", Font.systemFont(11))
    line(percent(r), Font.boldSystemFont(17))
  } else {
    put(w, f.place + " rain", Font.semiboldSystemFont(14))
    put(w, f.days[0].label + " " + percent(r) + ", " + amount(r) + " in", Font.systemFont(13))
    put(w, f.days[1].name + " " + percent(t) + ", " + amount(t) + " in", Font.systemFont(13))
  }
  return w
}

function message(words) {
  const w = base()
  put(w, "Peninsula Rain", Font.semiboldSystemFont(13))
  w.addSpacer(6)
  const t = put(w, words, Font.systemFont(12), SOFT)
  t.lineLimit = 5
  return w
}

// ---------- Day view ----------

// Where the Euro feed stops having real 3-hour detail. Past about 6 days its 3-hour values are
// 6-hour totals cut into equal halves, so from there on it is shown in 6-hour blocks.
function detailEnds(hourly) {
  const members = Object.keys(hourly).filter(k => k !== "time")
  let end = 0
  hourly.time.forEach((t, i) => {
    if (i && (t * 1000) % BLOCK === 0 && members.some(k => Math.abs(hourly[k][i] - hourly[k][i - 1]) > 0.05)) end = t * 1000
  })
  return end
}

function hourName(ms) {
  return new Date(ms).toLocaleString("en-US", { timeZone: ZONE, hour: "numeric" })
}

// "3–4 PM" or "11 AM–12 PM"
function hourSpan(a, b) {
  const [from, to] = [hourName(a), hourName(b)]
  const same = from.slice(-2) === to.slice(-2) && b - a < 12 * HOUR
  return (same ? from.slice(0, -3) : from) + "–" + to
}

// One day as each model's own blocks, which fill it exactly, and as the main view's list: hours from the
// Weather Service as far as they fill whole 6-hour blocks, then the blend's blocks.
function dayDetail(f, day, now) {
  const first = Math.floor(day.start / BLOCK) * BLOCK
  const last = day.end
  const slot = 3 * HOUR
  const weekday = ms => new Date(ms).toLocaleString("en-US", { timeZone: ZONE, weekday: "short" })
  const times = []
  for (let t = first; t <= last; t += slot) {
    times.push(hourName(t) + (weekday(t) !== day.name ? " " + weekday(t) : ""))
  }
  // Blocks have no correction of their own, but a part of a day can't be likelier than the day.
  const part = (i, t, size) => {
    if (!f.loaded[i] || t + size <= now) return null
    const r = scaled(rainIn(f.loaded[i].hourly, MODELS[i].stepHours, t, t + size), MODELS[i], f.place)
    return r && { ...r, chance: day.rain[i] ? Math.min(r.chance, day.rain[i].chance) : r.chance }
  }
  const block = (t, size, r) => ({
    row: (t - first) / slot, rows: size / slot, chance: percent(r), amount: r ? amount(r) + " in" : "",
    inches: r ? r.inches : 0, color: boxColor(r, (HEAVY_HOUR * size) / HOUR), bar: barWidth(r, size), from: t, to: t + size,
  })
  const column = (label, r, blocks) => ({ label, chance: percent(r), amount: amount(r) + " in", blocks })
  const models = MODELS.map((m, i) => {
    const blocks = []
    const detail = m.stepHours === 3 && f.loaded[i] ? detailEnds(f.loaded[i].hourly) : 0
    for (let t = first; t < last;) {
      const whole = Math.floor(t / BLOCK) * BLOCK + BLOCK
      const size = whole <= detail ? slot : BLOCK
      blocks.push(block(t, size, part(i, t, size)))
      t += size
    }
    return column(m.label, day.rain[i], blocks)
  }).filter((_, i) => !MODELS[i].blendOnly)
  const mixed = []
  const byHour = []
  const byBlock = []
  // "3–4 PM", "11 AM–12 PM", or "Sat 10–11 PM" for the evening before.
  const span = (a, b) => (weekday(a) !== day.name ? weekday(a) + " " : "") + hourSpan(a, b)
  // The same in the narrow column of the hourly rows, with 11 PM–12 AM as "11 PM–12".
  const short = h => span(h, h + HOUR).replace(/–12 [AP]M$/, m => (/ [AP]M–/.test(span(h, h + HOUR)) ? "–12" : m))
  for (let t = first; t < last; t += BLOCK) {
    const b = block(t, BLOCK, blend(MODELS.map((m, i) => (day.blend && !day.rain[i] ? null : part(i, t, BLOCK)))))
    mixed.push(b)
    const left = []
    for (let h = Math.max(t, Math.floor(now / HOUR) * HOUR); h < t + BLOCK; h += HOUR) left.push(h)
    const rain = f.hours && f.hours.rain
    if (rain && !byBlock.length && left.every(h => rain[h])) {
      for (const h of left) byHour.push({ ...block(h, HOUR, rain[h]), time: span(h, h + HOUR), short: short(h), hour: true, amount: amount(rain[h]), wind: rain[h].wind === null ? "–" : rain[h].wind, gust: rain[h].gust === null ? "–" : rain[h].gust, windy: windyRain(rain[h]), raw: rain[h] })
    } else byBlock.push({ ...b, time: span(t, t + BLOCK), tall: true })
  }
  const parts = []
  let likeliest = ""
  if (byHour.length) {
    const top = byHour.reduce((a, b) => (b.raw.chance > a.raw.chance || (b.raw.chance === a.raw.chance && b.inches > a.inches) ? b : a))
    likeliest = top.raw.chance < 0.1 ? "Little chance of rain in any hour" : "Rain likeliest " + top.time + ", " + top.chance
    parts.push({
      title: "Hour by hour",
      about: "",
      rows: byHour.map(({ raw, ...b }) => b),
    })
  }
  if (byBlock.length) parts.push({ title: "6-hour blocks", about: "", rows: byBlock })
  let summary = "No forecast for this day"
  if (day.rest) summary = likeliest
  else if (day.blend) {
    const top = mixed.reduce((a, b) => (b.inches > a.inches ? b : a))
    summary = top.inches < 0.01 ? "Little or no rain" :
      "Most rain " + span(top.from, top.to) + ", about " + top.inches.toFixed(2) + " in"
  }
  const known = day.rain.filter(Boolean)
  const low = amount(known.reduce((a, b) => (b.inches < a.inches ? b : a), known[0] || null))
  const high = amount(known.reduce((a, b) => (b.inches > a.inches ? b : a), known[0] || null))
  const spread = known.length < 2 ? "" : low === high ? "The models agree on " + high + " in." : "The models range from " + low + " to " + high + " in."
  return {
    key: day.key, color: boxColor(day.main, HEAVY_DAY), name: day.name, date: day.date, summary, spread, times, models, parts,
    chance: percent(day.main), amount: amount(day.main) + " in", rest: !!day.rest,
    wind: windLine(f, day),
    whole: day.rest ? "Rest of today" : day.label === "Today" ? "Rest of today, no hourly forecast right now" : "Whole day",
  }
}

const PAGE = `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><style>
*{box-sizing:border-box;min-width:0}
body{margin:0;padding:18px 14px 40px;background:#0b0b0d;color:#fff;font:15px/1.35 -apple-system,system-ui,sans-serif}
#top{display:flex;align-items:center;justify-content:space-between;gap:4px 8px;flex-wrap:wrap;margin:0 0 6px}h1{font-size:min(24px,5.8vw);line-height:1.1;margin:0;white-space:nowrap}
select{min-height:44px;padding:0 28px 0 10px;border:0;border-radius:10px;color:#fff;font:600 16px/1.2 -apple-system,system-ui,sans-serif;-webkit-appearance:none;appearance:none;background:#26262a url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='white' stroke-width='2'/%3E%3C/svg%3E") no-repeat right 10px center}select:disabled{opacity:.5}p{margin:0 0 8px}#sum,#wind{color:#62b0f5;font-size:17px;font-weight:600}#wind{color:#ffd27a;margin-top:-6px}
#compare{margin:0 0 10px;border-radius:10px;background:#1a1a1d;font-size:14.5px;line-height:1.35}#compare summary{position:relative;padding:8px 30px 6px 12px;list-style:none;cursor:pointer}#compare summary::-webkit-details-marker{display:none}#compare p{margin:0 0 3px}#compare p b{font-weight:600}#compare p{color:#b3b3ba}#compare p b{color:#fff}#compare summary:after{content:"▾";position:absolute;right:11px;top:8px;color:#8cc4f5}#compare[open] summary:after{content:"▴"}#compare .in{padding:0 12px 10px}#compare .in div{display:grid;grid-template-columns:1fr auto 66px;gap:0 12px;padding:5px 0;border-top:1px solid #2e2e33;font-size:14px;font-variant-numeric:tabular-nums}#compare .in div.new{grid-template-columns:1fr auto auto}#compare .in b{font-weight:600;text-align:right}
#flood{display:block;width:100%;min-height:32px;margin:-6px 0 4px;padding:0;background:none;color:#ff8fc4;font-size:17px;text-align:left}
#roads{margin-top:26px}#roads .areas{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:8px 0 4px}#roads .areas div{padding:8px 10px;border-radius:8px;background:#1a1a1d;font-size:13px;color:#b3b3ba;line-height:1.25}#roads .areas b{display:block;font-size:24px;line-height:1.2;color:#fff}
#roads svg{display:block;width:100%;height:auto;margin:8px 0;border-radius:8px;background:#101a22}#roads .mile{display:flex;justify-content:space-between;gap:12px;padding:5px 10px;margin:0 0 2px;border-radius:7px;background:#1a1a1d;font-size:14px}
#reports{margin-top:26px}#reports .rep{display:grid;grid-template-columns:66px 1fr;gap:0 8px;padding:7px 10px;margin:0 0 2px;border-radius:7px;background:#1a1a1d;font-size:14px;line-height:1.3;overflow-wrap:anywhere}#reports .rep i,#reports .rep small{font-style:normal;font-size:13px;color:#b3b3ba}#reports .rep small{grid-column:2}
#reports summary{display:flex;justify-content:space-between;align-items:center;min-height:44px;padding:0 10px;margin:0 0 2px;border-radius:7px;background:#26262a;font-size:14px;font-weight:600;list-style:none;cursor:pointer}#reports summary::-webkit-details-marker{display:none}#reports summary span{font-weight:400;color:#b3b3ba}#reports summary span:after{content:" ▾"}#reports [open] summary span:after{content:" ▴"}
#roads .scale{display:flex;flex-wrap:wrap;gap:2px 12px;font-size:12px;color:#b3b3ba}#roads .scale i{display:inline-block;width:16px;margin-right:5px;border-radius:5px;vertical-align:middle}#roads .note{margin:10px 0 0}
#days{display:flex;gap:8px;overflow-x:auto;margin:0 -14px 6px;padding:0 14px}
button{flex:none;min-width:58px;min-height:48px;border:0;border-radius:10px;background:#26262a;color:#fff;font:600 15px/1.2 -apple-system,system-ui,sans-serif}
button small{display:block;font-weight:400;font-size:12px;color:#b3b3ba}
#days button{min-height:44px}#days button small{color:#fff}#days{padding-top:4px;padding-bottom:4px}#days button[aria-pressed=true]{box-shadow:0 0 0 3px #fff}#view button[aria-pressed=true]{background:#fff;color:#0b0b0d}
#tools{display:flex;gap:6px;margin:0 0 4px}#tools button{flex:1 1 auto;min-width:0;min-height:44px;padding:0 8px;font-size:14px;white-space:nowrap}#tools button:disabled{opacity:.5}#tools .new{background:#62b0f5;color:#0b0b0d}
#view{display:flex;flex:2 1 auto;gap:2px;padding:3px;border-radius:12px;background:#26262a}#tools #view button{min-height:38px}
#line{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 2px}#line button{flex:none;width:44px;min-height:0;height:30px;margin:0 -10px 0 0;padding:0;background:none;color:#8cc4f5;font-size:0}#line button:before{content:"?";display:inline-block;width:22px;border:1.5px solid #8cc4f5;border-radius:50%;font-size:14px;line-height:22px;height:22px;box-sizing:content-box}
#help{box-sizing:border-box;width:min(560px,calc(100% - 28px));max-height:82vh;overflow:auto;padding:4px 16px 0;border:0;border-radius:16px;background:#26262a;color:#d6d6db;font-size:14px;line-height:1.4}#help::backdrop{background:#000b}#help h2{margin:14px 0 4px;color:#fff}#help p{margin:0 0 8px}#help #done{position:sticky;bottom:0;display:block;width:100%;min-height:48px;margin:8px 0 0;border-radius:0;background:#26262a;color:#8cc4f5;font-size:16px}
#status{min-height:18px;margin:0;font-size:13px;color:#b3b3ba}
[hidden]{display:none!important}#grid{display:grid;column-gap:6px}#list .head{display:flex;align-items:center;gap:10px;padding:0;text-align:left;font-size:26px;line-height:1.2}#list .head span{font-size:17px;color:#fff;white-space:nowrap}#list .head small{flex:1;font-size:13px;font-weight:400;color:#b3b3ba}
h2{font-size:15px;margin:8px 0 4px}#list .tall+h2,#list .row+h2{margin-top:16px}h2 small{display:block;font-size:13px;font-weight:400;color:#b3b3ba}
.row,.key{display:grid;grid-template-columns:112px 44px 50px 52px;justify-content:space-between;align-items:center;padding:0 12px 0 10px;text-align:right}.key{margin:0 0 4px;font-size:12px;color:#b3b3ba}
.row{width:100%;min-height:30px;margin:0 0 2px;border-radius:7px;color:#fff;font-weight:400;font-size:15px;line-height:1.2;font-variant-numeric:tabular-nums;white-space:nowrap}.row.tall{min-height:44px}
.row.hour,.key.hour{grid-template-columns:92px 46px 40px 76px}.key small{display:block;font-size:11px;color:#8e8e96}.key{line-height:1.2;white-space:nowrap}.row i{font-style:normal;font-size:15px}.row.hour em{font-size:15px;color:#b3b3ba}.row .when{text-align:left;font-size:13px}.row b{font-size:16px}.row em{font-style:normal;font-size:14px}.row.windy.hour{--rest:#3d3010;box-shadow:inset 0 0 0 1.5px #d9a93c}.row.windy.hour em{color:#ffdc94;font-weight:700}
@media(max-width:359px){#tools button{padding:0 5px;font-size:12px}.row,.key{grid-template-columns:100px 40px 44px 46px;padding:0 6px}.row.hour,.key.hour{grid-template-columns:80px 42px 34px 70px;padding:0 6px}.row.hour i,.row.hour em{font-size:13px}.row.hour .when{letter-spacing:-.4px}.row{font-size:13px}.row b{font-size:14px}.row em,.row .when{font-size:12px}}
.head{padding:0 0 10px;text-align:center;font-weight:600}.head span{display:block;font-weight:400;font-size:13px;color:#b3b3ba}
.time{font-size:13px;color:#b3b3ba;transform:translateY(-9px);white-space:nowrap}.time i{display:block;font-style:normal;font-size:11px}
.block{margin-bottom:3px;border-radius:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.2}
.block b{font-size:16px}.block span{font-size:13px}
.note{margin:22px 0 0;font-size:13px;color:#b3b3ba;overflow-wrap:anywhere}a{color:#8cc4f5}
</style></head><body><div id="top"><select id="place" aria-label="Place"></select><h1 id="title"></h1></div><p id="sum"></p><p id="wind"></p><button id="flood"></button><details id="compare"><summary></summary><div class="in"></div></details><div id="days"></div><div id="tools"><div id="view"><button data-v="blend">Blend</button><button data-v="advanced">Advanced</button></div><button id="refresh" aria-label="Refresh forecast">Refresh</button><button id="update">Update</button></div><div id="line"><p id="status" role="status"></p><button id="ask" aria-label="How to read this page">?</button></div><div id="list"></div><div id="grid"></div>
<section id="roads"><h2>Flooding on 101 and 280</h2><div class="areas"></div><svg role="img" aria-label="Map of 101 and 280 from San Francisco to San Jose, colored by the chance of flooding on each mile"></svg><div class="scale"></div><h2>Likeliest spots</h2><div class="miles"></div><p class="note">An estimate, not a warning. Never drive into water. Right now: <a href="https://quickmap.dot.ca.gov">Caltrans QuickMap</a> or <a href="https://511.org">511.org</a>. Road shapes © OpenStreetMap contributors.</p></section>
<section id="reports"><h2>Recent flood reports<small></small></h2><div></div></section>
<p class="note" id="missing"></p>
<dialog id="help" aria-label="How to read this page"><h2>Hourly rows</h2>
<p>Chance is for 0.01 in of rain or more. The blue bar is how much: a full bar is __HEAVY__ in an hour. An hour's chance is usually lower than the whole day's.</p>
<p>Wind is the steady wind, the number most weather apps show. Gusts are the short bursts on top, and real ones can be a good deal stronger, above all near the water. Both are the stronger forecast at either end of the hour.</p>
<p><b>Yellow rows</b> are windy rain: at least a 50% chance, with gusts of __WINDY__ mph or more.</p>
<p id="hours"></p>
<h2>Days</h2><p id="about"></p>
<p>Bluer days are wetter. Days run from <span class="end"></span> to <span class="end"></span>, because the models' blocks end there and not at midnight. Past the hours, a 6-hour block goes by its average hour.</p>
<p>The models' whole-day chances are corrected for how past forecasts turned out; the boxes in Advanced are not. Amounts for San Jose, SJC and Sunnyvale are scaled to the gauge at SJC.</p>
<div id="compareHelp"><h2>How the days compare</h2><p></p></div>
<div id="floodHelp"><h2>Flooding</h2><p id="floodAbout"></p><p id="floodNote"></p></div>
<h2>Places</h2><p><span id="saved"></span> The two San Francisco places have their own hours, but share the same days.</p>
<button id="done">Done</button></dialog>
<p class="note" id="credits"></p><script>{
let D=__DATA__
const $=i=>document.getElementById(i)
const add=(to,tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;to.append(e);return e}
const paint=(e,b)=>{e.style.background=b.color;add(e,"b",b.chance);if(b.amount)add(e,"span",b.amount);if(b.hour){const w=add(e,"i",b.wind+" / ");add(w,"em",b.gust)}if(b.windy)e.classList.add("windy")}
let day=D.days[0].key,view=D.view
// Flooding: drawn from numbers and names only, set as attributes and text.
const LEVELS=[[0,"under 1%",6,"#8f4a70"],[.01,"1 to 3%",9,"#b8488a"],[.03,"3 to 6%",13,"#e85fa5"],[.06,"6 to 12%",17,"#ff9fcd"],[.12,"over 12%",22,"#ffe0ee"]]
const draw=(to,tag,set,text)=>{const e=document.createElementNS("http://www.w3.org/2000/svg",tag);for(const k in set)e.setAttribute(k,set[k]);if(text)e.textContent=text;to.append(e);return e}
const flooding=f=>{const box=$("roads"),part=s=>box.querySelector(s),m=D.map;$("flood").hidden=!f||!f.line;box.hidden=$("floodHelp").hidden=!f;if(!f)return
$("flood").textContent=f.line+", see map";$("floodAbout").textContent=f.about;$("floodNote").textContent=f.note
for(const s of [".areas","svg",".scale",".miles"])part(s).textContent=""
for(const[c,n]of f.areas){const e=add(part(".areas"),"div");add(e,"b",c);e.append(n)}
for(const[n,c]of f.miles){const e=add(part(".miles"),"div","","mile");add(e,"span",n);add(e,"b",c)}
const g=part("svg");g.setAttribute("viewBox","0 0 976 "+m.height);draw(g,"path",{d:m.land,fill:"#24282d","fill-rule":"evenodd"})
f.p.map((p,i)=>[p,i]).sort((a,b)=>a[0]-b[0]).forEach(([p,i])=>{const l=LEVELS.filter(x=>p>=x[0]).pop();draw(g,"path",{d:m.miles[i].d,fill:"none",stroke:l[3],"stroke-width":l[2],"stroke-linecap":"round","stroke-linejoin":"round"})})
const word=(x,y,t,size,fill,end)=>draw(g,"text",{x,y,"text-anchor":end?"end":"start","font-size":size,"font-weight":600,fill,stroke:"#24282d","stroke-width":7,"paint-order":"stroke"},t)
for(const[n,x,y]of m.towns)n==="San Jose"?word(964,y+64,n,32,"#b3b3ba",true):word(x+18,y,n,32,"#b3b3ba")
word(318,388,"101",32,"#fff");word(318,600,"280",32,"#fff")
for(const[,t,w,c]of LEVELS){const e=add(part(".scale"),"span"),i=add(e,"i");i.style.height=w/2.6+"px";i.style.background=c;e.append(t)}}
// How the days compare, on today's page: the words first, the numbers on a tap.
const compare=on=>{const box=$("compare"),C=D.compared,top=box.querySelector("summary"),to=box.querySelector(".in");box.hidden=!C||!on;$("compareHelp").hidden=!C;if(C)$("compareHelp").querySelector("p").textContent=C.note;top.textContent=to.textContent="";if(box.hidden)return
for(const[a,b]of C.lines){const e=add(top,"p",a+": ");add(e,"b",b)};
for(const[n,r,g]of C.rows){const e=add(to,"div");add(e,"span",n);add(e,"b",r);add(e,"b",g)}
for(const[n,r,g]of C.changes){const e=add(to,"div","","new");add(e,"span",n);add(e,"b",r);add(e,"b",g)}
}
// The saved reports, with today's rows shown and each earlier day folded. Only on today's page.
const reports=on=>{const box=$("reports"),to=box.querySelector("div"),R=D.reports;box.hidden=!R||!on;to.textContent="";if(box.hidden)return
box.querySelector("small").textContent=R.about
R.days.forEach((d,i)=>{let e=to;if(i){e=add(to,"details");add(add(e,"summary",d.name),"span",d.count)}else if(!d.rows.length)add(to,"div","None today.","rep").style.display="block"
for(const x of d.rows){const w=add(e,"div","","rep");add(w,"i",x.time);add(w,"b",x.where);if(x.what)add(w,"small",x.what)}})}
$("flood").addEventListener("click",()=>$("roads").scrollIntoView({behavior:"smooth"}))
const show=()=>{const d=D.days.find(x=>x.key===day)||D.days[0],wide=view==="advanced",cols=wide?d.models:[]
$("title").textContent=d.name+" "+d.date
$("sum").textContent=d.summary;$("wind").textContent=d.wind;$("wind").hidden=!d.wind
$("about").textContent=(wide?"Each column is one model, in its own forecast blocks. "+(d.rest?"The block under way includes rain that may already have fallen, so no total is given for the rest of today. Tap Blend for that.":"The line at the top is the blend."):D.recipe+(d.rest?"":" "+d.spread))
$("missing").textContent=d.rest&&!wide?"":D.missing
for(const b of $("view").children)b.setAttribute("aria-pressed",b.dataset.v===view)
for(const b of $("days").children)b.setAttribute("aria-pressed",b.dataset.k===d.key)
const l=$("list"),g=$("grid");l.textContent=g.textContent="";flooding(d.flood);reports(d===D.days[0]);compare(d===D.days[0]);if(wide)$("about").textContent+=D.leftOut;l.hidden=wide;g.hidden=!wide
if(!wide){const h=add(l,"div",d.chance,"head");add(h,"span",d.amount);add(h,"small",d.whole)
for(const p of d.parts){const t=add(l,"h2",p.title);if(p.about)add(t,"small",p.about);if(p.rows.some(r=>r.hour)){const k=add(l,"div","","key hour");add(k,"span");for(const[w,u]of [["Chance"],["Rain","in"],["Wind / gusts","mph"]]){const e=add(k,"span",w);if(u)add(e,"small",u)}}
for(const r of p.rows){const e=add(l,"div","","row"+(r.tall?" tall":"")+(r.hour?" hour":""));add(e,"div",r.short||r.time,"when");paint(e,r);e.style.background="linear-gradient(90deg,#155fca "+r.bar+"%,var(--rest,#1a1a1d) "+r.bar+"%)"}}
return}
g.style.gridTemplateColumns="62px repeat("+cols.length+",1fr)";g.style.gridTemplateRows="auto repeat("+(d.times.length-1)+",46px) 20px"
add(g,"div")
for(const m of cols){const h=add(g,"div",m.label,"head");if(!d.rest){add(h,"span",m.chance);add(h,"span",m.amount)}}
d.times.forEach((t,i)=>{const[a,b,c]=t.split(" "),e=add(g,"div",a+" "+b,"time");if(c)add(e,"i",c);e.style.gridArea=(i+2)+"/1"})
cols.forEach((m,c)=>m.blocks.forEach(b=>{const e=add(g,"div","","block");e.style.gridArea=(b.row+2)+"/"+(c+2)+"/span "+b.rows
paint(e,b)}))}
const build=()=>{$("place").textContent="";for(const p of D.places)add($("place"),"option",p).value=p;$("place").value=D.place;$("days").textContent=$("credits").textContent="";$("status").textContent=D.loaded;$("hours").textContent=D.hours;$("saved").textContent=D.saved
for(const e of document.querySelectorAll(".end"))e.textContent=D.end
$("update").hidden=!D.updates;$("update").textContent=D.waiting?"Get update":"Update";$("update").className=D.waiting?"new":""
for(const d of D.days){const b=add($("days"),"button",d.name);b.dataset.k=d.key;b.style.background=d.color;add(b,"small",d.date.slice(0,5));b.addEventListener("click",()=>{day=d.key;show()})}
for(const part of D.credits.split(/(https:\\/\\/\\S+\\.pdf|Open-Meteo\\.com|CC BY 4\\.0|weather\\.gov|\\n\\n)/)){
if(part==="\\n\\n"){add($("credits"),"br");add($("credits"),"br");continue}
const u=part.startsWith("https")?part:{"Open-Meteo.com":"https://open-meteo.com/","CC BY 4.0":"https://creativecommons.org/licenses/by/4.0/","weather.gov":"https://www.weather.gov/mtr/"}[part]
if(u)add($("credits"),"a",part).href=u;else $("credits").append(part)}
show()}
// The explanations open over the page. Phones too old for that get them at the bottom instead.
const help=$("help")
$("ask").addEventListener("click",()=>{if(help.showModal){help.showModal();help.scrollTop=0}else{help.setAttribute("open","");help.scrollIntoView()}})
$("done").addEventListener("click",()=>{if(help.close)help.close();else help.removeAttribute("open")})
help.addEventListener("click",e=>{if(e.target===help&&help.close)help.close()})
build();document.querySelector("#days [aria-pressed=true]").scrollIntoView({inline:"center",block:"nearest"})
for(const b of $("view").children)b.addEventListener("click",()=>{view=b.dataset.v;show()})
// Refresh and Update are asked of the script through an address it catches. It answers with receive().
let wait=0
const free=on=>{clearTimeout(wait);$("refresh").disabled=$("update").disabled=$("place").disabled=!on;if(on)$("place").value=D.place}
const ask=(what,words)=>{free(false);$("status").textContent=words;wait=setTimeout(()=>{free(true);$("status").textContent="That took too long. Check your connection and try again."},45000);(window.tellScript||(to=>{location.href=to}))("peninsula-rain://"+what)}
$("refresh").addEventListener("click",()=>ask("refresh","Getting the latest forecast…"))
$("place").addEventListener("change",()=>{const p=$("place").value;ask("place/"+encodeURIComponent(p),"Getting "+p+"…")})
$("update").addEventListener("click",()=>ask("update","Looking for a new version…"))
window.receive=(data,words,done)=>{if(data){D=data;build()}free(true);if(done)$("update").hidden=true;$("status").textContent=words}
}</script></body></html>`

// Everything the page shows.
async function pageData(f, now, advanced, reuse = REUSE) {
  const hours = f.hours
  const [waiting, flooding, reports, compared] = await Promise.all([updateWaiting(now), loadFlooding(now, reuse), loadReports(now), compareDays(f, now, reuse)])
  return {
    place: f.place, places: LISTED.includes(f.place) ? LISTED : [f.place, ...LISTED], view: advanced ? "advanced" : "blend",
    loaded: "Loaded " + clock(f.at) + ".", updates: !!UPDATE_URL && !ON_WEB, waiting, end: hourName(f.days[0].end),
    hours: hours ? "Hours come from the National Weather Service's automated blend, run at " + clock(hours.run) +
      ". They can differ from weather.gov and from the day totals, which blend three models. Use them to judge when rain is likely, not to trust an exact hour." :
      "The Weather Service's hourly forecast didn't load or is out of date, so every day, today included, shows 6-hour blocks.",
    recipe: "One forecast blended from three models: " + MODELS.map(m => Math.round(m.weight * 100) + "% " + m.label).join(", ") + ".",
    missing: f.missing.length ? f.missing.join(" and ") + " didn't load, so the rest share its weight." : "",
    leftOut: MODELS.some(m => m.blendOnly) ? " Google's forecast is in the blend, but its terms don't allow its own column on a public page." : "",
    saved: ON_WEB ? "The place you pick at the top is remembered in this browser. To open this page like an app, choose Add to Home Screen in the browser's Share or menu button." :
      "The place you pick at the top is saved, and the Home Screen widget follows it the next time iOS refreshes the widget. " +
      "A widget with a place typed in Edit Widget, under Parameter, keeps that place.",
    credits: CREDITS + (ON_WEB ? "\n\nFor personal, noncommercial use. Version " + VERSION + "." : UPDATE_URL ? "\n\nWidget version " + VERSION + "." : ""),
    days: f.days.map(d => ({ ...dayDetail(f, d, now), flood: dayFlooding(flooding, d) })),
    map: flooding && flooding.map,
    reports: reports && reportDays(reports, now),
    compared,
  }
}

// How one day's rain and wind compare with another's, such as ["much drier", "less windy"]. Null if neither matters.
function versus(a, b) {
  const words = []
  const some = v => typeof v === "number"
  if (some(a.inches) && some(b.inches) && Math.max(a.inches, b.inches) >= 0.1) {
    const [low, high] = [a.inches, b.inches].sort((x, y) => x - y)
    const same = high - low < SAME.inches || high < SAME.ratio * low
    const word = a.inches > b.inches ? "wetter" : "drier"
    words.push(same ? "about as wet" : (high - low >= 0.5 && high >= 2.5 * low ? "much " : "") + word)
  }
  if (some(a.gust) && some(b.gust) && Math.max(a.gust, b.gust) >= 25) {
    const off = a.gust - b.gust
    words.push(Math.abs(off) < SAME.gust ? "about as windy" : (Math.abs(off) >= 20 ? "much " : "") + (off > 0 ? "windier" : "less windy"))
  }
  if (!words.length) return null
  return words.length > 1 && words.every(w => w.startsWith("about")) ? ["about as wet and windy"] : words
}

// Today against the last wet and windy day, tomorrow against today, and how the coming days' forecast has changed.
async function compareDays(f, now, reuse) {
  try {
    const { year, month, day } = localParts(now)
    const at = i => new Date(Date.UTC(year, month - 1, day + i, 12))
    const key = i => at(i).toISOString().slice(0, 10)
    const named = (k, how) => new Date(k + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", ...how })
    const short = k => named(k, { weekday: "short" }) + " " + named(k, { month: "2-digit", day: "2-digit" })
    const amount = v => (typeof v !== "number" ? "–" : v < 0.005 ? "0 in" : v.toFixed(2) + " in")
    const mph = v => (typeof v !== "number" ? "–" : v + " mph")
    const lines = []
    const rows = []

    // SFO decides which day was the last storm, so everyone gets the same one. The numbers are the picked place's own.
    const end = i => Math.floor(localMidnight(year, month, day + i + 1) / BLOCK) * BLOCK
    const ends = k => end(Math.round((Date.parse(k + "T12:00:00Z") - at(0)) / (24 * HOUR)))
    const [sfo, radar] = await Promise.all([loadMeasured("SFO", now, reuse), loadRadar(f.place, key(-45), key(0), now, reuse)])
    // The two airports have wind readings of their own. Other places go by the Weather Service's hourly estimate.
    const station = { "SFO airport": "SFO", "SJC airport": "SJC" }[f.place]
    const measured = station && (station === "SFO" ? sfo : await loadMeasured(station, now, reuse))
    const reading = k => (measured && measured[k] ? measured[k].gust : null)
    if (radar) {
      const top = (from, to) => (f.hours ? f.hours.topGust(from, to) : null)
      const storm = Object.keys(sfo || {}).filter(k => k < key(0) && sfo[k].inches >= STORM.rain && sfo[k].gust >= STORM.gust && radar[k] !== undefined).sort().pop()
      const before = storm && { inches: radar[storm], gust: station ? reading(storm) : await pastGust(f.place, ends(storm) - 24 * HOUR, ends(storm)) }
      const row = f.days.find(d => d.key === key(0))
      const over = !row // after 10 PM the forecast has moved on to tomorrow
      const begun = end(-1)
      // A new day has no radar total at first. Later than that, one is missing and can't be guessed.
      const known = radar[key(0)] !== undefined || now - begun < 4 * HOUR
      const sofar = { inches: radar[key(0)] || 0, gust: station ? reading(key(0)) : top(begun, Math.min(now, end(0))) }
      const ahead = over ? 0 : top(Math.ceil(now / HOUR) * HOUR, end(0))
      let today = null
      if (known && (over || row.rest)) today = {
        inches: sofar.inches + (over ? 0 : row.rest.inches),
        gust: ahead === null || (sofar.gust === null && !station) ? null : Math.max(ahead, sofar.gust || 0),
      }
      const next = f.days.find(d => d.key === key(1))
      const tomorrow = next && next.blend && { inches: next.blend.inches, gust: top(end(0), end(1)) }
      const stormName = storm === key(-1) ? "yesterday" : storm && short(storm)
      const a = storm && today && versus(today, before)
      // Forecasts often miss the strongest gusts, so tomorrow's is held against today's from the same feed, not a reading.
      const b = today && tomorrow && versus(tomorrow, station ? { inches: today.inches, gust: top(begun, end(0)) } : today)
      if (a) lines.push(["Today vs " + stormName, a.join(", ")])
      if (b) lines.push(["Tomorrow vs today", b.join(", ")])
      if (a) rows.push([storm === key(-1) ? "Yesterday" : stormName, amount(before.inches), mph(before.gust)])
      if (a || b) {
        rows.push([over ? "Today" : "Today so far", amount(sofar.inches), mph(sofar.gust)])
        if (!over) rows.push(["Today in all", amount(today.inches), mph(today.gust)])
      }
      if (b && station) rows.push(["Today by estimate", amount(today.inches), mph(top(begun, end(0)))])
      if (b) rows.push(["Tomorrow", amount(tomorrow.inches), mph(tomorrow.gust)])
    }

    // Against the oldest forecast this phone remembers, as long as that is most of a day old.
    const changes = []
    const old = f.past[0]
    if (old && now - old.at >= 18 * HOUR) {
      const then = localParts(old.at)
      const from = named(new Date(Date.UTC(then.year, then.month - 1, then.day, 12)).toISOString().slice(0, 10), { weekday: "short" })
      const said = new Map()
      for (const d of f.days.filter(d => d.key > key(0) && d.key <= key(4))) {
        const was = old.days[d.key]
        if (!was || !d.blend) continue
        const is = { inches: d.blend.inches, gust: f.hours && f.hours.topGust(d.start, d.end) }
        const v = versus(is, was)
        const words = v && v.filter(w => !w.startsWith("about")).join(", ")
        if (!words) continue
        said.set(words, [...(said.get(words) || []), d.name])
        changes.push([short(d.key), amount(was.inches).replace(" in", "") + " → " + amount(is.inches), mph(was.gust).replace(" mph", "") + " → " + mph(is.gust)])
      }
      if (said.size) lines.push(["Since " + from, [...said].map(([words, names]) => names.join(", ") + " " + words).join(" · ")])
      if (changes.length) changes.unshift(["Forecast", from + " → now", ""])
    }
    if (!lines.length) return null
    return {
      lines, rows, changes,
      note: "All for " + f.place + ". Today in all adds what is still forecast. " +
        (rows.length ? "Rain that fell is by weather radar, which can lag an hour and miss some. " +
          (station ? "Past gusts were measured at the airport. Forecasts often miss the strongest ones, so tomorrow's wind is compared with today's hourly estimate, not with the reading. " :
            "No station here measures every gust, so past gusts are the Weather Service's hourly estimate. Real ones can be stronger. ") : "") +
        (changes.length ? "\"Since\" compares two forecasts saved " + (ON_WEB ? "in this browser" : "on this phone") + ". " : "") +
        (rows.length ? "Radar and airport readings by way of the Iowa Environmental Mesonet." : ""),
    }
  } catch (e) {
    console.log("Comparing days: " + e)
    return null
  }
}

// The saved flood reports by calendar day, newest first.
function reportDays({ checked, reports }, now) {
  const say = (ms, how) => new Date(ms).toLocaleString("en-US", { timeZone: ZONE, ...how })
  const date = ms => say(ms, { weekday: "short" }) + " " + say(ms, { month: "2-digit", day: "2-digit" })
  const time = ms => say(ms, { hour: "numeric", minute: "2-digit" })
  const days = [{ name: "Today", date: date(now), rows: [] }]
  for (const x of reports) {
    const d = date(x.last)
    let day = days.find(y => y.date === d)
    if (!day) days.push(day = { name: d, date: d, rows: [] })
    const again = x.count > 1 ? "reported " + x.count + " times" + (x.at < x.last ? " since " + (date(x.at) === d ? "" : date(x.at) + " ") + time(x.at) : "") : ""
    day.rows.push({ time: time(x.last), where: x.where, what: [x.what, again].filter(Boolean).join(", ") })
  }
  return {
    about: "Unconfirmed calls to the highway patrol." +
      (now - checked > HOUR ? " Last checked " + clock(checked) + "." : ""),
    days: days.map(d => ({ name: d.name, count: d.rows.length === 1 ? "1 report" : d.rows.length + " reports", rows: d.rows })),
  }
}

const chanceWords = p => (p < 0.01 ? "under 1%" : Math.round(p * 100) + "%")

// The flooding part of one day, or null for days without an estimate.
function dayFlooding(flooding, day) {
  const d = flooding && flooding.days.find(x => Date.parse(x.end) === day.end)
  if (!d) return null
  const top = Math.max(...Object.values(d.areas))
  const likeliest = d.p.map((p, i) => ({ p, ...flooding.map.miles[i] })).sort((a, b) => b.p - a.p).slice(0, 5)
  return {
    line: top < FLOOD_WORTH_A_LINE ? "" : "Flooding on 101 or 280: up to " + chanceWords(top),
    areas: Object.entries(d.areas).map(([name, p]) => [chanceWords(p), name]),
    miles: likeliest.map(m => [m.road + " near " + m.near, chanceWords(m.p)]),
    p: d.p,
    about: "The chance that someone reports flooding on 101 or 280 somewhere in each county" + (day.label === "Today" ? ", earlier today included." : " that day.") +
      (d.rough ? " This far ahead it is a rougher guess." : ""),
    note: "From the " + clock(Date.parse(flooding.run)) + " Weather Service forecast" + (flooding.gaps ? " and radar with a few hours missing" : "") +
      ". A personal estimate from past storms. El Camino and city streets aren't in it, and a road can flood without being on this list.",
  }
}

const inPage = value => JSON.stringify(value).replace(/</g, "\\u003c")

// The answer to a tap on Refresh: new page data, or none if nothing could be loaded, and a line about it.
async function refreshed(place) {
  const now = Date.now()
  const f = await loadForecast(place, now, JUST_NOW)
  if (!f.ready) return [null, "Couldn't load a forecast. Check your connection and try again."]
  const fresh = f.loaded.filter(m => m && now - m.at < JUST_NOW).length
  const data = await pageData(f, now, false, JUST_NOW)
  if (!fresh) return [data, "Couldn't reach the forecast service. This is the forecast loaded " + clock(f.at) + "."]
  if (fresh < MODELS.length) return [data, "Some of the forecast is new, but not every model loaded. Try again in a few minutes."]
  return [data, "You have the latest forecast, loaded " + clock(f.at) + "."]
}

// The answer to a new place in the list. The place is saved for the widget and for the next time the page opens.
async function moved(place, own) {
  const now = Date.now()
  const f = await loadForecast(place, now)
  if (!f.ready) return [null, "Couldn't load " + place + ". Check your connection and try again."]
  const data = await pageData(f, now, false)
  FileManager.local().writeString(pickPath(), place)
  return [data, data.loaded + (own ? " The widget you tapped stays on " + own + "." : " Place saved.")]
}

// The answer to a tap on Update.
async function updated() {
  const { code, version } = await download()
  if (version <= VERSION) return [null, "You already have the newest version."]
  install(code)
  return [null, "The new version is installed. Close this page and tap the widget again to use it.", true]
}

async function showDays(f, now, advanced, own) {
  const data = await pageData(f, now, advanced)
  const view = new WebView()
  let work = null
  let place = f.place
  const widgetPlace = own ? f.place : null
  const answer = async (job, failed) => {
    let reply
    try {
      reply = await job()
    } catch (e) {
      console.log(e)
      reply = [null, failed]
    }
    await view.evaluateJavaScript("receive(" + reply.map(inPage).join(",") + ")", false)
  }
  const jobs = {
    refresh: () => answer(() => refreshed(place), "Couldn't refresh. Check your connection and try again."),
    place: next => answer(async () => {
      if (!Object.keys(PLACES).includes(next)) throw new Error("unknown place " + next)
      const reply = await moved(next, widgetPlace)
      if (reply[0]) place = next
      return reply
    }, "Couldn't change the place. Try again."),
    update: () => answer(updated, "Couldn't update, so nothing was changed. Try again later."),
  }
  // Taps on the two buttons and the list of places arrive here. Links open in Safari, so the forecast stays where it is.
  view.shouldAllowRequest = request => {
    const job = /^peninsula-rain:\/\/(refresh|update|place)\/?(.*)$/.exec(request.url)
    if (job) {
      if (!work) work = jobs[job[1]](decodeURIComponent(job[2])).catch(e => console.log(e)).then(() => { work = null })
      return false
    }
    if (!request.url.startsWith("https://")) return true
    Safari.open(request.url)
    return false
  }
  await view.loadHTML(PAGE.replace(/__WINDY__/g, WINDY).replace("__HEAVY__", HEAVY_HOUR).replace("__DATA__", () => inPage(data)))
  await view.present(true)
  if (work) await work // an update under way when the page is closed still finishes
}

// ---------- Run ----------

async function main() {
  const now = Date.now()
  const family = config.widgetFamily || "large"
  const query = args.queryParameters || {}
  // "San Jose", "Advanced" and "San Jose, Advanced" all work, in any order and case.
  const typed = String(args.widgetParameter || query.place || "").toLowerCase()
  const advanced = /\badvanced\b/.test(typed) || query.view === "advanced"
  const name = typed.replace(/\badvanced\b/, "").replace(/^[\s,]+|[\s,]+$/g, "")
  const named = name ? ALSO[name] || Object.keys(PLACES).find(p => p.toLowerCase() === name) : DEFAULT_PLACE
  // Only a place in Parameter beats the picked one. Links made before version 17 carry a place but not "own".
  const own = !!name && (!!args.widgetParameter || query.own === "1")
  const place = own ? named : pickedPlace() || named
  let widget
  let forecast = null
  let retry = HOUR / 2 // so the rest of today and a newly picked place keep up; saved forecasts are reused for an hour
  if (!place) {
    widget = message("Unknown place. Use one of: " + LISTED.join(", ") + ". You can add Advanced.")
  } else {
    const f = await loadForecast(place, now)
    forecast = f
    if (!f.ready) {
      widget = message("No forecast could be loaded. It will try again by itself.")
    } else if (family.startsWith("accessory")) widget = lockScreen(f, family)
    else if (family === "small") widget = small(f)
    else if (family === "medium") widget = medium(f)
    else widget = advanced ? largeAdvanced(f) : large(f)
  }
  widget.refreshAfterDate = new Date(Math.min(now + retry, dayWindows(now, 1)[0].end + 60000)) // the earliest time; iOS decides the real one
  const ready = forecast && forecast.ready
  widget.url = ready ? pageLink(forecast, advanced, own) : URLScheme.forRunningScript()
  if (config.runsInWidget) Script.setWidget(widget)
  else if (ready) await showDays(forecast, now, advanced, own)
  else await widget.presentLarge()
  Script.complete()
}

// Google's terms don't allow a service built on its data in these countries. Told by the device's own time zone.
const NOT_OFFERED = ["Asia/Tokyo", "Asia/Seoul", "Asia/Jakarta", "Asia/Pontianak", "Asia/Makassar", "Asia/Jayapura",
  "America/Havana", "Asia/Tehran", "Asia/Pyongyang", "Europe/Simferopol"]

// The browser version: only the page.
async function openInBrowser() {
  const now = Date.now()
  if (NOT_OFFERED.includes(Intl.DateTimeFormat().resolvedOptions().timeZone)) {
    return config.showProblem("This forecast isn't offered where you are, because of the terms of the Google data in it.")
  }
  const f = await loadForecast(pickedPlace() || DEFAULT_PLACE, now)
  if (f.ready) await showDays(f, now, false, false)
  else config.showProblem("The forecast didn't load. Check your connection and reload the page. If it keeps happening, the free forecast service may be at its daily limit for your network, which resets at " + hourName(Math.ceil(now / (24 * HOUR)) * 24 * HOUR) + " Pacific.")
}

try {
  await (ON_WEB ? openInBrowser() : main())
} catch (e) {
  await rescue(e)
  Script.complete()
}
// End of Peninsula Rain

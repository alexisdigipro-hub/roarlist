// What a shot list is, and the only door between the screens and the computer (files, images, PDF).

export type Shot = {
  id: string
  size: string        // ECU, CU, MCU, MS, MWS, WS, EWS, INS, OTS, POV, 2S, or anything typed
  angle: string       // eye, high, low, dutch, overhead, ground
  move: string        // static, pan, tilt, dolly, track, handheld, steadicam, gimbal, crane, drone, zoom
  lens: string        // free text: 35mm, 24-70…
  description: string
  cast: string
  duration: number    // seconds, 0 = not set
  notes: string
  image: string       // file name inside the project's images folder, '' = none
  done: boolean
}

// The floor plan of a scene (Alex, 10 Dec 2026: "a floor plan and a plan for the lights, on the location photos I give
// you, like the moodboard"): a picture underneath (a sketch of the space or a recce photo) and marks on it, each at a
// place given as a share of the picture's width (x) and height (y), 0,0 top left.
export type PlanKind = 'camera' | 'light' | 'actor' | 'prop' | 'note'
export type PlanItem = {
  id: string
  kind: PlanKind
  x: number           // 0..1 across the picture
  y: number           // 0..1 down the picture
  rot: number         // degrees clockwise, 0 = towards the top of the picture
  label: string       // A, B / K1, K2 / Γιώργος
  shots: string[]     // camera: the shots taken from here, by number (1A, 1B)
  lens: string        // camera: 35mm
  height: string      // camera: 160cm, low mode…
  fixture: string     // light: Aputure 600d + softbox 90
  kelvin: number      // light: 3200, 5600… 0 = not set
  power: string       // light: 50%, 1/4 CTO, ND…
  role: string        // light: key, fill, back, practical, ambience, bounce, negative
  beam: number        // camera or light: how wide, in degrees (0 = from the lens, or 40 for a light)
  notes: string
}
export type Plan = {
  image: string       // the picture underneath (file in the images folder), '' = a plain grid
  block: string       // when it is shot: Studio 11:00, Day 15:30, Dusk 17:00, Night as day…
  ratio: number       // its width / height, learned when it loads (4:3 until then)
  photos: string[]    // the scene's recce photos
  items: PlanItem[]
  notes: string       // the scene's light: time of day, mood, what to avoid ("no frames towards the door after 17:00")
}

// The script, paragraph by paragraph (Alex, 10 Dec 2026: "a tab like the storyboard with the script per scene,
// paragraph by paragraph, so I can tick whether I forgot something"): each paragraph says which shots cover it.
export type ScriptPara = {
  id: string
  text: string
  shots: string[]     // the shots that cover it, by number (1A, 1B)
  done: boolean       // ticked: checked, nothing forgotten
}

export type Scene = {
  id: string
  number: string      // "1", "12A"…
  heading: string     // INT. KITCHEN - NIGHT
  shots: Shot[]
  plan?: Plan         // the floor plan with cameras and lights, when the scene has one
  script?: ScriptPara[] // the scene's script, paragraph by paragraph
  src?: string        // RoarSet: the RoarWriter scene heading this scene came from (its element id)
}

export type Project = {
  id: string
  title: string
  client: string
  director: string
  dop: string
  date: string        // shoot day, YYYY-MM-DD
  aspect: string      // storyboard frames: 16:9, 2.39:1, 1.85:1, 4:3, 1:1, 9:16
  notes: string
  scenes: Scene[]
  order?: string[]    // shooting order: scene ids as On set shows them ([] = the script's order)
  writer?: string     // RoarSet: the RoarWriter script this list was made from (its id)
  createdAt: number
  updatedAt: number
}

export type ProjectSummary = { id: string; title: string; date: string; updatedAt: number; shots: number; done: number; cover: string }

export type PrintMode = 'list' | 'board' | 'plan' | 'script'

// the words the printed page needs, in the app's language
export type PrintLabels = Record<'scene' | 'shot' | 'frame' | 'size' | 'angle' | 'move' | 'lens' | 'description' | 'cast' | 'duration'
  | 'notes' | 'client' | 'director' | 'dop' | 'date' | 'shots' | 'total' | 'done', string> & {
  plan?: Record<string, string> // the floor plan's words (cameras, lights, Kelvin…)
  script?: Record<string, string> // the script tab's words
  values: Record<string, string>
  paper?: 'A4' | 'Letter'
  hide?: string[] // columns left out: frame, size, angle, move, lens, cast, duration, notes
}

export type MenuCommand = 'new' | 'import' | 'export-pdf' | 'export-board' | 'export-plan' | 'export-script' | 'export-html' | 'export-file' | 'add-scene' | 'add-shot' | 'settings'

export interface ListApi {
  platform: string // darwin, win32… or 'web'
  imageSrc(projectId: string, file: string): string | Promise<string>
  list(): Promise<ProjectSummary[]>
  get(id: string): Promise<Project | null>
  create(title: string): Promise<Project>
  save(p: Project): Promise<void>
  saveNow(p: Project): void // blocking, for the moment the window closes
  duplicate(id: string, title: string): Promise<Project>
  remove(id: string): Promise<void>
  saveImage(projectId: string, bytes: ArrayBuffer, ext: string): Promise<string>
  exportPdf(id: string, mode: PrintMode, labels: PrintLabels): Promise<boolean>
  exportHtml(id: string, mode: PrintMode, labels: PrintLabels): Promise<boolean>
  exportFile(id: string): Promise<boolean>
  importFile(): Promise<Project | null>
  onMenu(cb: (c: MenuCommand) => void): () => void
  onOpened(cb: (p: Project) => void): () => void
}


# Architecture simulator

Plain JavaScript modules, no build step and no libraries. `index.html` loads `js/app.js`.

| File | What it does | Knows about |
| --- | --- | --- |
| `js/components.js` | The component library, all settings, and the kinds of failures | nothing else |
| `js/model.js` | The architecture as plain data: checking, limits, connecting, layout | components |
| `js/engine.js` | Discrete-event simulation. No page, no clock, no `Math.random` | components |
| `js/worker.js` | Runs the engine in a Web Worker, live or as a batch for Compare | engine |
| `js/review.js` | The automatic review and the suggested failures | model |
| `js/canvas.js` | The drawing, in 3D and flat: SVG, mouse, touch, moving requests | model |
| `js/iso.js` | The 3D view's geometry and objects. Places in the model are the same in both views | components |
| `js/panels.js`, `js/charts.js` | The panel on the right | model, review |
| `js/app.js` | State, undo, and everything that connects the parts | all |
| `js/assistant.js` | Describes the model as text, asks, and applies the answer to the model | model |
| `js/prompt.js` | What the assistant is told, built from the component library. The relay imports it too | components |
| `js/export.js` | JSON, Mermaid and the Markdown document | model, review |
| `js/traffic.js` | How the traffic changes during a run: waves, a spike, a day, Black Friday. Add a shape here and its name in `PARAMS.pattern` | nothing else |
| `js/share.js` | Packs a drawing into a link and reads it again. Old links must keep working, so never change what `d=1` means | model |
| `js/sharebox.js` | The Share box: short links through the relay, the long kind, and the list of links made here | share |
| `js/health.js` | The health check: which parts to break, what the senders notice, and which changes help. Add a test in `tests()`, a change to try in `remedies()` | engine, model |
| `js/mascot.js` | Otto the octopus: his drawing, his moods and his fixed lines | nothing else |
| `js/examples.js` | The seven examples | model |

**A new kind of component:** add one `define()` in `components.js`. The library, settings, simulation, files, review and assistant pick it up. In 3D it looks like a service until it gets a shape in `SHAPES` in `iso.js`. A new *behaviour* (not source, cron, service, cache or broker) also needs code in `engine.js`.

## The drawings on project pages

`js/embed.js` turns every `<div data-architecture="name">` into a drawing to turn and click, with a tour by Otto. It uses `js/view.js`, `view.css` and the same canvas as the simulator, in a read-only mode. The drawings are short lists in `js/architectures.js`: parts, lines and the steps of the tour. **When a project changes, change its list too.** A `<` in front of a line in a step means something comes back along a line.

**The same run every time:** each component has its own random stream made from the seed and its id, so changing one part leaves the luck of the others alone. That is what makes Compare fair.

**Tests:** `npm test` in the project folder (`scripts/test-arkitektur.mjs`). They check the engine against queueing theory, among other things.

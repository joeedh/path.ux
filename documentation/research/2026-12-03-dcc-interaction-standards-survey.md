# Survey: interaction behaviour standards in 3D DCC and CAD apps

Date: 2026-12-03. Apps: Blender, Maya, Unreal Engine editor, Fusion (360), Onshape.
Purpose: reference for later design work. It makes no recommendations for any host application.

## 0. Method and confidence

- Each claim is tagged by evidence:
  - **[V]** seen in vendor documentation during this session's searches (links in section 9).
  - **[K]** from the author's prior knowledge, not re-checked. Treat as a lead, not a fact.
  - **[?]** uncertain or version-dependent; check before relying on it.
- A verification pass (2026-12-03) checked the earlier [K] claims: Blender against its bundled manual, the other four against vendor docs. Results are applied below and logged in section 8. A claim the docs neither support nor contradict stays [K] or [?].
- "Standard" here means a behavioural contract that holds across object types and editors inside one app, so a user can predict it. Looks and layout are out of scope.

## 1. Summary table

| Axis                       | Blender                                                                                                           | Maya                                                     | Unreal editor                                                                              | Fusion                                                                                             | Onshape                                                               |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Unit of "what is selected" | Datablock-level object, plus per-editor element selection (mesh elements, bones, keyframes, nodes, outliner rows) | DAG/DG nodes, plus component masks                       | Actors, then components; sub-elements in Modeling mode (opt-in) and BSP Brush Editing mode | Bodies, faces, edges, sketch entities, components, timeline items                                  | Parts, faces, edges, sketch entities, features in the list            |
| Modes                      | Explicit, global per object (Object/Edit/Sculpt/Paint/Pose...)                                                    | Implicit: menu sets plus selection-mask and tool context | Explicit editor modes (Select, Landscape, Foliage, Mesh Paint, Modeling, Fracture)         | Workspaces (Design, Render, Simulation, Manufacture, Drawing); sketch is an in-context environment | Part Studio / Assembly / Drawing tabs; sketch is a feature-edit state |
| Tool slots                 | Per workspace and mode active tool; brush assets per paint mode                                                   | One active tool context; per-tool Tool Settings          | Per mode toolbox, tool lifecycle with accept/cancel                                        | One active command; dialogs are modal                                                              | One active feature dialog                                             |
| Last-operation recall      | Adjust Last Operation panel, Repeat Last, Repeat History                                                          | Repeat last (G), Script Editor echo, Recent Commands     | Undo History; no redo-with-parameters                                                      | Timeline: edit any past feature                                                                    | Feature list: edit any past feature                                   |
| Radial menus               | Pie menus, user-editable keymap                                                                                   | Marking menus and hotbox, user-editable                  | None found [?]                                                                             | Marking menu (right-click)                                                                         | None found; vertical context menu                                     |
| Viewport display           | Overlays and shading popovers, three engines                                                                      | Show/Shading/Lighting menus, renderer dropdown           | View modes, show flags                                                                     | Visual style, display settings                                                                     | Display states, view cube                                             |
| Window manager             | Split/join areas, no free docking; workspaces                                                                     | Docked panels, layouts, workspaces                       | Slate tab docking, floating, layouts                                                       | Fixed panes plus workspaces                                                                        | Browser tabs, fixed panes                                             |
| History                    | Linear undo stack + Undo History                                                                                  | Undo queue + construction history                        | Transaction undo + Undo History                                                            | Parametric timeline                                                                                | Parametric feature list, versions, branches                           |

## 2. Selection

### 2.1 Blender

- Box, circle and lasso select exist as toolbar tools (with Tweak) in the 3D viewport, Sequencer and Sequencer preview. [V] Select Similar is Shift-G in Edit Mode. [V]
  - One verb set (click, Shift-extend, All/None/Invert, Select Linked) shared by mesh elements, bones, curve points, nodes, keyframes and outliner rows is [K]. It is the most-cited consistency win.
- Active vs selected is a first-class distinction: the last (de)selected object is the Active Object (yellow outline), other selected objects are orange, and there is at most one active. [V] Holding Alt while confirming applies a property change to all selected objects. [V]
- Edit Mode has three selection modes (vertex, edge, face), set by a header button or shortcut. [V] The 1/2/3 keys are [K].
- The Outliner has a Disable Selection toggle for objects and collections, separate from visibility. [V]
- Left-click select is the default; right-click select is a preference. [V] "Since 2.80" is [K].

### 2.2 Maya

- Selection masks: F8 toggles object/component selection; F9, F10, F11 and F12 select vertex, edge, face and UV components; F7 is multi-component; Q (with the left mouse button) opens the Selection Mask marking menu. [V]
- Components are reached by mask switching rather than by a separate global mode. [K] The earlier claim that mask state follows the selected object was not found and is dropped.
- With several objects selected, the last-selected "key object" is drawn in a different colour (the colour setting is named "Lead object"). [V]
- Quick Select Sets (Create > Sets) and Selection Priority (Preferences > Selection; it decides which component type a marquee picks first) exist. [V] The help does not call them selection filters.

### 2.3 Unreal editor

- Selecting in the viewport or the Outliner highlights the same actor; LMB picks the object under the cursor, Ctrl/Shift add. The Details panel shows the selected actor's properties and can be filtered by component. [V] Selecting components within an actor was not found on a doc page. [K]
- Element selection: in Modeling mode it is off by default, enabled in Modeling Quick Settings (re-enter the mode); Triangle Edit selects triangles and vertices directly. [V] The level editor's Brush Editing mode (Shift+7) exposes vertices, edges and faces of BSP geometry brushes. [V] Element selection inside asset editors (Material, Blueprint, Sequencer), each with its own rules, is [K].
- Consequence: selection behaviour is less uniform across editors than Blender's, because each asset editor is a separate window with its own rules. [K]

### 2.4 Fusion

- A Selection Priority filter limits picking to one type (bodies, faces, edges, components); only one is active; clicking the active one clears it. [V]
- Command dialogs asking for specific selection inputs, each with its own filter, is [K]; no official page found. The Selection Filters menu itself is [V].
- Box select: dragging left-to-right selects objects entirely enclosed (window); right-to-left selects those enclosed or crossed. [V] Window, Freeform and Paint are separate selection modes, and a Select Through option exists. [V]
- Selection filter state is shared across workspaces, which users report as a nuisance (Design's filter overrides Manufacture's). [V, forum thread]

### 2.5 Onshape

- In a feature dialog a highlighted field means a graphics selection is required. [V] "Always bound to a named input field" is [K].
- Selecting a part or curve in the Parts list cross-highlights its features; selecting a face or part in the graphics area highlights associated features. [V] Whether a row highlights its geometry was not confirmed.
- Box select: left-to-right selects entities entirely within the box (blue), right-to-left those the box touches (yellow); in Part Studios and Assemblies, and per tech tips in Sketches. [V]
- Contextual selection filters: not found in the selection help; the "Create Selection" presets target model faces. [V] The earlier claim is unsupported.

### 2.6 Takeaways

- Blender's standard is a shared selection set (set, active) with the same verbs across editors. Maya and the CAD apps instead filter by type.
- CAD apps bind selection to a command input slot; DCCs bind it to an implicit "current selection".

## 3. Modes and tool slots

### 3.1 Blender

- Modes are per-object and global to the viewport: Object, Edit, Sculpt, Vertex/Weight/Texture Paint, Pose, Particle Edit, Grease Pencil modes. [K]
- There is one active tool per workspace and mode, and it is remembered: Extrude stays active across a trip to Object Mode and back. [V]
- Tools carry their own keymap, shown in the status bar. [V] The Tool Keys preference chooses Immediate (the key starts the operation) or Active Tool (the key only selects the tool and shows its gizmo). [V] Alt Tool Access uses the active tool without its gizmo. [V]
- The Spacebar Action preference can open the toolbar under the cursor, with tool keys. [V]
- Brush assets, since 4.3: brushes are assets in libraries; the active brush is still referenced from the mode's tool settings, and the asset shelf lists brushes valid for the current mode. [V] The old per-brush toolbar slots (one toolbar entry per brush type) were reorganised, with community reports of groups of brush tools no longer reachable. [V, forum reports; not an official changelog]
- The asset shelf size and display settings are stored per mode. [V] The manual lists Brush as a data-block "used as brush assets in sculpt and paint modes". [V]
- Contract to note: **mode owns tool state; tool state survives mode switch.**

### 3.2 Maya

- "Modes" are weaker: menu sets (Modeling F2, Rigging F3, Animation F4, FX, Rendering) change the set-specific menus; seven menus (File, Edit, Create, Select, Modify, Display, Windows) stay in every set. [V] Whether shelves swap, or tool state is preserved, was not found. [?]
- Double-clicking a tool icon in the Toolbox opens its Tool Settings (also Windows > General Editors > Tool Settings). [V] "One active tool at a time" and the tool list are [K]; Artisan is a legacy name.
- `Y` re-selects the last non-transform tool, `G` repeats the last action. [V]
- Component-mask state plays the role Blender gives Edit Mode.

### 3.3 Unreal editor

- Editor Modes are explicit and have shortcuts: Shift+1 Select, Shift+2 Landscape, Shift+3 Foliage, Shift+5 Modeling. [V]
- Landscape mode has three sub-modes (Manage, Sculpt, Paint) shown as icons at the top of the mode panel. [V]
- Most Modeling tools preview the edit and show a Tool Confirmation panel with Cancel and Accept; cancelling or leaving the mode discards the edit, switching tools applies it. [V] The API lists Accept, Cancel and Complete commands on the Interactive Tools Framework. [V]
- Mode panels open to the left of the viewport. [V]

### 3.4 Fusion

- Workspaces select the command set and data type (Design, Render, Animation, Simulation, Manufacture, Drawing). Ctrl+[ and Ctrl+] cycle them. [V]
- Inside Design, tools are organised in tabs: Solid, Surface, Mesh, Sheet Metal, T-Spline tools under Utilities, and Sketch as a contextual tab. [V] A Plastic tab was not found in official help. [?]
- Sketch as an environment with an explicit Finish Sketch is [K].
- Right-click the root component > "Do not capture Design History" deletes the existing timeline irreversibly; a Base Feature allows direct edits inside a parametric timeline. [V]

### 3.5 Onshape

- The graphics area shows the active Part Studio, Assembly or other tab. [V] The Drawing tab, imported-file tabs and a per-tab toolbar were not confirmed. [K]
- Editing is "a feature in a dialog"; the red X discards edits. [V] The accept (green check) wording is unverified. [K]

### 3.6 Takeaways

- Three patterns: **global mode** (Blender, UE), **mask/context** (Maya), **document type** (Fusion, Onshape).
- Only Blender and UE give each mode its own remembered tool and tool-settings object.
- UE's Accept/Cancel tool lifecycle resembles CAD dialogs and Blender's modal operators.

## 4. Operators, redo and the "last command" idea

- **Blender** [K]:
  - Adjust Last Operation lets you tweak an operator's parameters after running it: a bottom-left HUD panel in editors that support it, or a popup on F9. [V] The manual warns that the panel can outlive later actions, and using it then resets work to the state before the original call. [V] "Every action is an operator" and the REGISTER/UNDO flag detail are [K].
  - Repeat Last and Repeat History (a list of repeated actions, like Undo History) are in the Edit menu. [V]
  - A Python Tooltips preference shows a property's Python path; developer extras add Copy Python Command and Operator Search. [V] The Info editor logging operators as Python was not found in the manual. [K]
- **Maya** [K/V]:
  - The Script Editor can echo commands (History > Echo all commands; an option, and MEL unless the tab is Python) [V]; `G` repeats the last one [V]; the hotbox shows recent commands [V].
  - Tool Settings window holds persistent per-tool settings; the Channel Box and Attribute Editor edit node attributes live.
  - Because the dependency graph keeps construction history, re-editing earlier operations is via nodes, not via a last-op panel.
- **Unreal** [V/K]: an Undo History panel exists under Edit (documented for the Static Mesh and Blueprint editors, not found for the level editor). [V] Within an active Modeling tool, undo works per change; after Accept the history records only the before and after mesh state. [V] No re-run-with-parameters panel was found; that is absence of evidence only. [?]
- **Fusion** [V/K]:
  - The Timeline records each feature and captures parametric history [V].
  - Double-clicking a feature (or right-click, Edit Feature) edits it [V]. Features right of the rollback marker do not compute; errors propagate to dependents, warnings generally do not, so errors can stay hidden until you roll forward (Autodesk University 2021 article) [V]. The Browser organises bodies, components, sketches and construction items [V].
  - This is a generalised "adjust last operation" over the whole history, with failure markers when later features break.
- **Onshape** [V/K]:
  - The feature list has a rollback bar: features below it are suppressed; drag it, or use Roll to here and Roll to end; arrow keys move it one step when selected [V].
  - The rollback position is shared with collaborators in some ways (view-only users lose live updates when they move it) and blocks release [V].
  - A versions-and-history graph, branches (workspaces) and merging, including protected branches, sit above that. [V]

### Takeaways

- Two families: **operator replay** (Blender: only the last op is live) and **parametric history** (Fusion, Onshape: all ops are live; Maya in a node-graph form).
- Supporting both needs commands that carry typed, serialisable parameters and a re-runnable pre-state.

## 5. Menus, radial menus, shortcuts, search

- **Blender** [V/K]:
  - Pie menus spread items radially around the mouse; press the invoking key, move toward an item, release to select. [V] Pie items support key accelerators (the underlined letters) and number keys. [V] Whether ordinary (non-pie) menus accept number keys was not found in the manual. [?] The default keys of specific pies (Tab, Z, period) are [K].
  - F3 is Menu Search, Q is a favourites quick menu, Ctrl-Space maximises an area, Ctrl-PageUp/PageDown cycle workspaces. [V]
  - Keymap presets (Blender, 2.7x, Industry Compatible) are selectable and editable. [V]
- **Maya** [V/K]:
  - Marking menus on RMB and Space for the hotbox are [K]. The Marking Menu Editor links a menu to the hotbox, a hotkey or a mouse button, and marking menus can sit in hotbox zones [V]. The Hotkey Editor requires duplicating the default set before editing [V].
- **Unreal** [V/K]: context menus (e.g. Outliner right-click) [V]; shortcuts under Edit > Editor Preferences > Keyboard Shortcuts, two bindings per command, import/export as .ini [V]; chord support not confirmed [?]; no radial menus found, which is absence of evidence [?].
- **Fusion** [V/K]:
  - Right-click shows a marking menu: frequent commands on the wheel, rest in an overflow menu [V].
  - `S` opens a shortcut dialog at the cursor; type to find a command, or Pin to Shortcuts [V]. The marking menu's second level holds Sketch commands [V]. Ctrl+[ / Ctrl+] cycle workspaces [V].
- **Onshape** [V/?]: Alt+C (Option+C on Mac) opens Search tools in a Part Studio or Assembly; Shift+/ toggles a searchable shortcut list filtered by tab type [V]. Right-click opens a vertical, sectioned context menu on an entity or blank space; no context toolbar is documented [V]. No radial/pie menu was found in Onshape help (they appear only for 3Dconnexion devices); absence of evidence [?].

### Takeaways

- Four common ingredients: **command search**, **radial menu bound to key hold**, **per-command shortcuts that are user-editable data**, **context menus by selection type**.
- Blender and Maya treat menus as data (keymap, Marking Menu Editor); Unreal and Onshape less so.

## 6. Viewport overlays and display

- **Blender** [V/K]: three kinds of toggles with distinct homes (per-mode overlay sections, the Gizmos popover, Workbench as the default viewport engine and the three engines are in the manual; the four shading-mode names are [K]):
  - _Shading_ (Wireframe/Solid/Material/Rendered) with the engine chosen in Render properties (EEVEE, Cycles, Workbench).
  - _Overlays_ popover: gizmo-like helpers drawn on top of any shading (grid, wireframe, normals, statistics, mode-specific overlays).
  - _Gizmos_ popover for navigation and tool widgets; per-mode overlay sections.
- **Maya** [V/K]: a panel Renderer menu lists Viewport 2.0 and Legacy Default Viewport (legacy marked unsupported from 2023) [V]; Show/Shading/Lighting menus [K]. Arnold appears as a choice in the standard Render View drop-down; a separate "Arnold Render View" was not found [V].
- **Unreal** [V/K]: Lit/Unlit/Wireframe [V]; Game View (G) renders only what is seen in-game [V]; real-time toggle (Ctrl+R) and camera speed (RMB + wheel, or viewport toolbar) [V]. Buffer visualisation and the Show menu of per-class flags are [K], not confirmed.
- **Fusion** [V/K]: the Navigation Bar controls orbit, pan, zoom and appearance, and includes the ViewCube [V]. "Display Settings" by name, visual style/environment/effects, and Browser visibility toggles are [K], not verified.
- **Onshape** [V/K]: display states are named hidden/visible arrangements of parts, subassemblies and mates [V]; Render Studio is a separate tab built from a Part Studio or Assembly, its scenes are snapshots needing a new version [V]; view cube [V]; per-part appearance [K].

### Takeaways

- The Blender split of _shading_ vs _overlay_ vs _gizmo_ is the most explicit. UE's per-class show flags are the most systematic filter by object type.
- Hidden vs unselectable vs render-disabled are separate flags in Blender, and also in Maya's layers; CAD apps conflate them more.

## 7. Window management

- **Blender** [V/K]: areas split, join, swap and resize by dragging corners and borders; the manual calls this "docking" but it is tiling, not free tab docking. [V] Each window has its own workspace. [V] Temporary floating windows and "any area can hold any editor" are [K].
- **Maya** [V/K]: a workspace selector holds a named arrangement of windows and panels [V]; dockable panels, panel layouts and separate editor windows are [K].
- **Unreal** [K]: Slate tabs dock anywhere and float; each asset opens in its own tabbed window; layouts can be saved. A doc search found only Content Drawer docking, so this stays unverified.
- **Fusion** [V]: the layout is Toolbar, Browser, Canvas, Timeline and Navigation Bar; workspaces and tabs change the toolbar.
- **Onshape** [K]: browser tabs per tab type; fixed side lists.

### Takeaways

- Interchangeable editors (Blender) are what make "every editor shares selection and keymap behaviour" possible. CAD apps avoid the problem by having few editors.

## 8. Verification log (2026-12-03)

- **Changed by checking:**
  - Unreal: element selection is not limited to Modeling mode and asset editors. Modeling mode's is opt-in, and BSP Brush Editing mode (Shift+7) has its own.
  - Maya: "mask state follows the selected object" dropped; menu sets change menus, and shelves and tool state were not found; Enter does not open Tool Settings (double-click does); Script Editor echo is an option; no separate Arnold Render View found.
  - Onshape: contextual selection filters unsupported; no context toolbar and no radial menu found; box-select direction does matter.
  - Fusion: Plastic tab not in official help; "Do not capture Design History" is irreversible, not a toggle; error and recompute behaviour comes from an Autodesk University article, not the timeline help.
  - Blender: number keys and underlined accelerators are confirmed for pie menus only; the manual's "docking" is tiling.
- **Still [K] or [?] after checking:**
  - Blender: Info editor logging operators; default keys of specific pies; the 1/2/3 mesh-mode keys.
  - Maya: Channel Box, Attribute Editor and construction history; Space/RMB invocation; whether shelves and tool state follow a menu set; dockable panels.
  - Unreal: per-asset-editor selection rules; docking and layouts; Show flags and buffer visualisation; chord shortcuts; absence of radial menus.
  - Fusion: per-dialog selection filters; Display Settings by name; Browser visibility toggles; Finish Sketch.
  - Onshape: per-tab toolbars; per-part appearance; geometry highlight from list rows; the green accept check.
- **Method limit:** the Maya, Unreal, Fusion and Onshape checks used search results plus a few fetched pages, so "not found" is weak evidence of absence.

## 9. Sources

- Blender bundled manual (interface/tool_system, undo_redo, window_system/areas, controls/buttons/menus, editors/preferences/keymap, scene_layout/object/selecting, editors/outliner/interface, render/render_engines)
- Blender brush assets: https://code.blender.org/2024/07/brush-assets-is-out/ ; manual "Manage Brushes": https://docs.blender.org/manual/en/4.3/sculpt_paint/brush/brush_management.html ; community feedback: https://devtalk.blender.org/t/brush-assets-feedback/35498
- Fusion selection and priority filters: https://help.autodesk.com/cloudhelp/ENU/Fusion-Model/files/SLD-SELECTION.htm ; https://help.autodesk.com/cloudhelp/ENU/Fusion-Model/files/SLD-SELECTION-PRIORITY-FILTERS.htm
- Fusion timeline: https://help.autodesk.com/cloudhelp/ENU/Fusion-Assemble/files/ASM-TIMELINE.htm ; interface: https://help.autodesk.com/cloudhelp/ENU/Fusion-GetStarted/files/GS-THE-FUSION-INTERFACE.htm ; marking menu: https://www.autodesk.com/products/fusion-360/blog/quick-tip-marking-menu/ ; Edit in Place: https://help.autodesk.com/cloudhelp/ENU/Fusion-Assemble/files/ASM-EDIT-IN-PLACE-SUPPORTED-COMMANDS.htm
- Onshape feature list and rollback: https://cad.onshape.com/help/Content/feature_list.htm ; https://www.onshape.com/en/resource-center/tech-tips/tech-tip-roll-to-here-roll-to-end
- Unreal more: https://dev.epicgames.com/documentation/en-us/unreal-engine/modeling-mode-in-unreal-engine ; https://dev.epicgames.com/documentation/en-us/unreal-engine/viewport-controls-in-unreal-engine ; https://dev.epicgames.com/documentation/en-us/unreal-engine/geometry-brush-actors-in-unreal-engine ; https://dev.epicgames.com/documentation/unreal-engine/customizing-keyboard-shortcuts-in-unreal-engine
- Fusion more: https://help.autodesk.com/cloudhelp/ENU/Fusion-Designs/files/ASM-USE-TIMELINE.htm ; https://help.autodesk.com/cloudhelp/ENU/Fusion-Designs/files/ASM-DO-NOT-CAPTURE-DESIGN-HISTORY.htm ; https://www.autodesk.com/products/fusion-360/blog/quick-tip-the-s-key/
- Onshape more: https://cad.onshape.com/help/Content/selection.htm ; https://cad.onshape.com/help/Content/Home/context_menus.htm ; https://cad.onshape.com/help/Content/searching_tools.htm ; https://cad.onshape.com/help/Content/shortcut_keys.htm ; https://cad.onshape.com/help/Content/Document/versions_and_history.htm ; https://cad.onshape.com/help/Content/Assembly/display_states.htm
- Unreal editor modes: https://dev.epicgames.com/documentation/en-us/unreal-engine/level-editor-modes-in-unreal-engine
- Maya more: https://help.autodesk.com/cloudhelp/2022/ENU/Maya-Scripting/files/GUID-B66020CC-1BBE-4EA1-B1DE-A288B044DD80.htm ; https://help.autodesk.com/cloudhelp/ENU/MayaCRE-Basics/files/GUID-D90A2BDB-FD05-4528-8A95-C33A02D15129.htm
- Maya hotkeys: https://help.autodesk.com/cloudhelp/2025/ENU/Maya-KeyboardShortcuts/files/GUID-30CACC9D-8FBE-4B85-8A8F-C5ADF32DDD4E.htm ; Marking Menu Editor: https://help.autodesk.com/cloudhelp/2015/ENU/MayaLT/files/Basics_Windows_and_Editors_Marking_Menu_Editor.htm

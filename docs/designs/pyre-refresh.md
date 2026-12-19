# Pyre refresh

Approved visual direction, 18 December 2026. See the [reviewed mockup](pyre-refresh/index.html).

## Overview and problem
Pyre is Forge’s shared design system. Its gallery showcases the components. The owner approved moving Forge from square warm panels and all-mono text to the reviewed graphite design. People need to distinguish live activity, decisions and completed work across chat, repository work, and settings without losing Forge's original pixel fire.

## Goals
Apply the same typography, surfaces, controls and density to every screen. Keep the square animated logo, molten button backgrounds and single primary action. Retain all routes, actions, keyboard access, accessible names, files, settings and confirmations. Keep the primary action above the fold at 1440 by 900. Support that size, 1024 by 768 and 390 by 844 without horizontal page scrolling. No new server features, theme selector or changes to stored data.

## Design
Bundle all fonts locally. Use Geist for interface text, JetBrains Mono for technical data and Silkscreen for the Forge wordmark. Group controls in softly rounded charcoal panels. Keep orange for focus, action and work. The navigation rail keeps real chat and repository links, the emergency stop near the top, and a phone menu. A compact header shows location and a Motion switch. Turning motion off freezes live graphics for this tab until re-enabled or reloaded. The system reduced-motion preference always wins, including live changes. Stop CSS, canvas and glyph animation across the tab including dialogs. Keep content, progress and status updates live.

Working glyphs use luminous three by three patterns with fading trails. Resting states stay still. A continuous bar holds the original Doom flames and a traveling shine inside the fill. Empty and completed bars stay still. Keep level selectors distinct from progress. Only the gallery's effort example uses the six-step brain and Galaxy effect. In the gallery, reviewers can try the glyph states, activity notch, effort slider and sample progress alongside the other real components.

## Risks and alternatives
A separate theme would leave two interfaces to maintain. Copying the prototype into the app would replace real repository data and controls with examples. Use shared parts throughout, with sample behavior restricted to the gallery. Denser layouts risk clipping controls, contrast problems and invisible focus. Check these visually and with the accessibility tests. Keep technical text breakable and menus clear of rounded clipping. The refresh leaves trust boundaries unchanged and introduces no remote resources. Many concurrent canvases can cost CPU. Retain visibility checks and restrict glyph timers to active states.

## Detailed Implementation Plan
1. Update web/package.json, web/package-lock.json and web/src/main.tsx to bundle the mockup's Geist variable font locally. In web/src/pyre/tokens.css use #090909, #141414 and #222222 layers, #303030 lines, #f5f5f5 text, #aaa secondary, #ff873d focus, 8px controls and 12px panels. Retain the original warm button bases, engine palette and wordmark. Revise web/src/pyre/DESIGN.md and index.ts for shared parts and exports.
2. In web/src/pyre/components update layout.tsx, parts.tsx, card.tsx, badge.tsx, tabs.tsx, button.tsx, switch.tsx, checkbox.tsx, input.tsx, select.tsx, textarea.tsx, dialog.tsx, composer.tsx, attach.tsx, menu.tsx, model-menu.tsx, settings.tsx and evidence.tsx. Apply the approved roles to the shell, panels, forms, compact data, dialogs and messages. Keep existing interaction and validation paths. Use a small set of shared line icons in icon.tsx with license attribution if reusing Lucide. In web/src/App.tsx provide the current location, preserve sidebar actions and wrap all views including dialogs in motion state.
3. In that components directory implement motion.tsx for tab state and OS preference changes. Use it in fire-canvas.tsx, button.tsx, glyph.tsx and level.tsx and gate CSS animation. In web/src/pyre/fire.ts support a still frame when paused and extinguish residual secondary heat after hover. Reuse fire-mark.tsx. Update fire-progress.tsx for clipped 15px flames, shine and completion, with bounded percentages. Keep the existing fractional Level behavior for settings and give the effort example its own native range input. Stop animation work on pause, keeping size and system preference observers until unmount.
4. Update web/src/views/PyreGallery.tsx to lead with the Pyre FireStrip header, Grid/List tabs and real component samples, keeping existing demonstrations and named regions. Use shared header and glyph parts for the fire study and activity. Update Chat.tsx, Login.tsx, RepoView.tsx, Runs.tsx, Team.tsx, Automations.tsx, RulesDebt.tsx, RepoSettings.tsx, RuleIdeas.tsx and web/src/ui/Markdown.tsx for remaining headings, technical data and panels where needed. AppSettings, Quality, Features and Inbox consume shared parts directly. Preserve real filters and actions. The mockup's example project, simulated verification and branch tree do not replace repository navigation.
5. Extend test/e2e/pyre.e2e.ts with motion, glyph, effort and progress checks. Run the gallery and new-ui flows at the three widths, including axe, Send inside the composer and viewport, dialogs, settings and keyboard navigation. Capture screenshots from the throwaway app. Run npm --prefix web run build before npm run test:e2e. Also run cargo test in app, node --test test/*.test.ts, npx tsc --noEmit -p web and npx oxlint web/src including forge/design-system. Never target this checkout with Forge.

Place MotionProvider in main.tsx above App, login and dialogs. useMotion combines a retained tab choice with live matchMedia. Set the CSS pause attribute on the document root for transitions, pseudo-elements and portal content. FireCanvas restarts startFire with paused after disposing the previous controller. In level.tsx Effort owns its native input. Preserve all ten glyph names, with an expanding research ring, waiting block, stuck cross, idle dot and idea spark alongside the five mockup examples in the stepper.

Exercise system override and restoration, pause across navigation and dialogs, static resting states and progress endpoints, live progress data when paused, Galaxy keyboard access and fractional settings. Check horizontal fit at 390×844, 1024×768 and 1440×900. Only desktop requires the main action above the fold. Preserve the original forge-control evidence after tests and save new proof in docs/designs/pyre-refresh/evidence.

## Evidence

The [recording](pyre-refresh/evidence/pyre.webm) shows the embedded [gallery](pyre-refresh/evidence/gallery.png), including Start run, Reset, the glyph stepper and Galaxy. The sample run is local to the gallery and uses `web/src/hooks/useSampleRun.ts`. It never starts a Forge job.

The throwaway app passed horizontal overflow and serious or critical axe checks at 390×844, 1024×768 and 1440×900 for new chat, Needs you, app settings, Team, Runs, rules and debt, Features, Automations and repository settings. See [desktop chat](pyre-refresh/evidence/home-1440.png), [phone chat](pyre-refresh/evidence/home-390.png), [phone Runs](pyre-refresh/evidence/runs-390.png) and [tablet settings](pyre-refresh/evidence/settings-1024.png).

The [phone chat cards](pyre-refresh/evidence/chat-action-card-390.png) show the corrected badge widths. The full run passed 24 of 26 tests against the initial build. Both failures were in Pyre. The final build passed all 11 tests in the Pyre and new UI files, including those two regressions.

## Main integration

[Headquarters on desktop](pyre-refresh/evidence/headquarters-1440.png) and [on a phone](pyre-refresh/evidence/headquarters-390.png) show the live project and agent counts. New chat opens the chief of staff at `/#/chat`. Session startup, desktop sign-in, login and the signed-in app share the Motion setting. The [Release page on a phone](pyre-refresh/evidence/release-390.png) keeps all six project tabs visible at 390 px.

The merged build passed checks for horizontal overflow and serious or critical axe violations on 13 screens at each of the three widths above. These covered Headquarters, Engineering, new chat, Pyre, Release, Needs you, app settings, Team, Runs, rules and debt, Features, Automations and project settings.

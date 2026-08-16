# Garda Harbour — Sirmione (startup fix)

A polished mobile-first harbour-control browser game set around a stylised version of the Sirmione peninsula on Lake Garda.

## Core rules

- Tap a vessel, then draw a route with your finger.
- Each incoming vessel has a destination badge: `A`, `B`, or `C`.
- Dock A is the Ferry Terminal.
- Dock B is the Old Port.
- Dock C is the Marina.
- Docks can only hold one vessel at a time.
- Docked vessels unload, then become departures and must be routed safely out of the map.
- **Any vessel-to-vessel collision ends the game immediately.**
- Striking the peninsula also ends the game.

## Vessel types

- Passenger ferry
- Lake cruiser
- Water taxi
- Speedboat
- Motor yacht
- Sailing yacht

Each has its own size, speed, acceleration, turning rate, scoring value, and synthesised engine character.

## Included polish

- Mobile-first responsive Canvas rendering
- Stylised Sirmione-inspired peninsula and old town
- Three working docks
- Smooth Chaikin-smoothed finger routes
- Different handling physics for every vessel class
- Animated wakes and water movement
- Continuous Web Audio engine loops with stereo panning by screen position
- Horns, docking sounds, selection sounds and collision audio
- Dynamic collision warning system
- Dock occupancy UI
- Incoming and departing traffic
- Progressive traffic density
- Saved high score
- Pause and sound controls
- PWA manifest, app icons and offline service worker
- iPhone safe-area support

## Publish on GitHub Pages

Upload every file in this ZIP to the root of a public GitHub repository.

Then open:

**Settings → Pages → Deploy from a branch → main → /(root) → Save**

Once GitHub finishes deploying, open the site in Safari on your phone and use **Share → Add to Home Screen**.

## Controls

1. Tap a vessel.
2. Keep your finger down and draw the route you want it to follow.
3. Release to set the course.
4. Tap the same vessel later to redraw its route.

The current release is intentionally focused on making route drawing, vessel movement, collision avoidance and sound feel good rather than adding lots of unrelated systems.


## Startup fix
This build fixes an initialization-order bug that could prevent the **OPEN THE HARBOUR** button from responding. The service-worker cache version has also been bumped so hosted copies refresh correctly.


## Routing / geography update

- The Sirmione peninsula is now visibly connected to a mainland land mass at the top of the map.
- Boats no longer use distant waypoint steering that cuts across the player's line.
- Finger routes are regularly resampled and only lightly smoothed.
- Route-following uses a pure-pursuit style controller with cross-track correction.
- Vessels automatically slow for tighter bends so heavy boats can stay on-course.
- Routes crossing land are rejected rather than silently altered.


## V2.1 startup fix

V2's map refactor accidentally removed the safe initial `resize()/buildMap()` call.
That caused the first animation frame to try to draw an empty land polygon, which
stopped the animation loop on the "HARBOUR OPENING" screen.

V2.1:
- initializes the map after all geography variables exist;
- adds defensive map initialization to drawing and game reset;
- uses a fresh service-worker cache to prevent the broken V2 JavaScript being reused.


## V2.2 Fair-play update

This build fixes unfair game-over behaviour:

- **Only a genuine boat-to-boat collision ends the shift.**
- Touching the Sirmione shoreline no longer ends the game; the vessel backs off and asks for a new course.
- Freshly spawned boats have a short protected entry period.
- Spawn locations are checked against existing vessels so boats do not appear on top of one another.
- Collision game-over uses a much tighter physical hull radius rather than the old broad proximity circles.
- Collision warnings remain deliberately generous.
- Boats without a player-drawn course slow to a crawl after entering instead of continuing blindly.
- Early traffic is slower and less dense, giving you time to route vessels.
- The map is visibly more zoomed out, with a smaller peninsula and wider water lanes.

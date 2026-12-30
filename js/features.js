/* Feature switches — what the app shows right now. Nothing here deletes code or data: flip a value back to true
   (or add a tab back to `tabs`) and that feature returns exactly as it was.
   Dec 2026: stripped down to the map + DNR depth-chart overlay while that part gets polished. */
(function (IL) {
  IL.FEATURES = {
    home: 'map',                                    // screen the app opens on
    tabs: ['map', 'plan'],                          // bottom tabs; one or none → the bar hides and the map gets the full screen
    //  all tabs: ['ontheice', 'map', 'log', 'plan', 'season', 'more']
    views: ['map', 'plan', 'explore', 'chart', 'whatsnew', 'welcome'], // screens you can reach (others open the map). Add 'ontheice','log','season','more','trips','lake','ice','moon','import' to restore.
    on: {
      // ---- map buttons ----
      chart: true,          // 📄 DNR chart: overlay opacity / align panel (or full-screen chart if no overlay)
      layers: true,         // ▤ basemap + layer list
      lookToggle: false,    // ⚙ Tools / Look switch (pointless with this few buttons)
      mnButton: false,      // MN → Explore (tap the lake name instead)
      readouts: false,      // to-truck / est. depth / mph strip
      satellite: false,     // 🛰 recent satellite imagery
      depthBand: false,     // ⇕ depth-range highlight
      offline: false,       // ⤓ save area offline
      holes: false,         // + Hole depth
      waypoints: true,      // + Waypoint (ice hazards stay behind `hazards`)
      drops: true,          // 🌡 Drop: temperature by depth from a Fathom beacon or typed in, plus its map (js/dropbook.js)
      measure: false,       // 📏
      // ---- map layers ----
      contours: true, outline: true, chartOverlay: true,
      nogo: true,           // Red Lake Nation waters + alarm — left on: legal/safety
      pins: true,           // spots + waypoints on the map (drag to move, tap to edit/delete)
      truckChip: true,      // 🛻 distance + direction to the truck waypoint, top of the map
      gpsHelp: true,        // explain location before the browser asks; when it's blocked, how to allow it again + Try again
      depthReadout: true,   // ⬇ depth under your GPS / any pin / press-and-hold, read off the DNR contours (js/depthcalc.js)
      myDepth: false, access: false, catches: false, hazards: false, track: false,
      // ---- behaviour ----
      navigate: false,      // ➤ Navigate here (pin popups, to-truck)
      share: false,         // ⤴ share pin
      alerts: false,        // tip-up / vehicle / hazard alarms + keep-screen-on
      // ---- Explore ----
      nearMe: true, surveyedFilter: true, planTrip: true /* Explore → Plan a trip here */, lakeDetails: false, access_list: false,
      // ---- Plan ----
      gearLink: false,      // "Open gear checklist" (lives in More)
      biteScience: true,    // 🔬 How the bite score works (explainer under "Why this score")
    },
  };
  IL.feat = (k) => IL.FEATURES.on[k] !== false;                       // unknown keys = on
  IL.viewAllowed = (id) => IL.FEATURES.views.includes(id);
  // hide every element marked data-f="<feature>" whose switch is off
  IL.applyFeatures = (root = document) => root.querySelectorAll('[data-f]').forEach((n) => n.classList.toggle('off', !IL.feat(n.dataset.f)));
  // …and a stylesheet so anything drawn later (popups, sheets, Explore cards) is hidden too
  const css = Object.entries(IL.FEATURES.on).filter(([, v]) => v === false).map(([k]) => `[data-f="${k}"]{display:none!important}`).join('\n');
  const st = document.createElement('style'); st.id = 'features-off'; st.textContent = css; document.head.appendChild(st);
})(window.IL);

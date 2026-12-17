(async () => {
  const banner = document.createElement("div");
  banner.setAttribute("role", "status");
  banner.style.cssText =
    "position:fixed;bottom:12px;right:12px;padding:12px;background:#20343c;color:white;z-index:9999";
  banner.textContent = "Loading SHIFT analytical data…";
  document.body.append(banner);
  try {
    const names = ["initial", "experiment", "science", "flags", "geography"];
    window.SHIFT_DATA = Object.fromEntries(
      await Promise.all(
        names.map(async (name) => {
          const response = await fetch(`data/${name}.json`);
          if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
          return [name, await response.json()];
        }),
      ),
    );
    for (const name of [
      "workspace",
      "geography",
      "membership-matrix",
      "landscape",
      "sensitivity",
      "ensemble",
      "mark-details",
      "tour",
    ]) {
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = `js/${name}.js`;
        script.onload = resolve;
        script.onerror = () => reject(new Error(`Failed to load ${name}`));
        document.body.append(script);
      });
    }
    // The 3D waterline is an ES module (three.js, vendored). It is optional:
    // if it cannot load, the 2D views keep working and its button is disabled.
    try {
      await import("./waterline.js");
    } catch (error) {
      console.warn("3D waterline unavailable:", error);
      document.getElementById("waterline3d").disabled = true;
    }
    window.SHIFT_READY = true;
    banner.remove();
  } catch (error) {
    banner.textContent = `SHIFT could not initialize: ${error.message}. Start with python run.py.`;
    console.error(error);
  }
})();

/* Orbivyx 31.1 — on-demand loading of optional libraries.
   URLs and versions are unchanged from the Campus HTML. */
(() => {
  "use strict";
  const libraries = Object.freeze({
    chart: {
      src: "https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js",
      ready: () => typeof window.Chart === "function"
    },
    pdf: {
      src: "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
      ready: () => typeof window.jspdf?.jsPDF === "function",
      referrerPolicy: "no-referrer"
    },
    opencv: {
      src: "https://docs.opencv.org/4.x/opencv.js",
      ready: () => window.cv != null,
      // OpenCV also has a separately initialized runtime, handled by the scanner.
      verifyOnLoad: false
    }
  });
  const pending = new Map();

  function load(name) {
    if (!Object.hasOwn(libraries, name)) return Promise.reject(new Error("Unknown optional library"));
    const spec = libraries[name];
    if (pending.has(name)) return pending.get(name);
    if (spec.ready()) return Promise.resolve();

    const script = document.createElement("script");
    script.async = true;
    script.src = spec.src;
    if (spec.referrerPolicy) script.referrerPolicy = spec.referrerPolicy;

    let resolve, reject, timer, settled = false;
    const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
    pending.set(name, promise);

    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      script.onload = script.onerror = null;
      if (error) {
        pending.delete(name);
        script.remove();
        reject(error);
      } else {
        resolve();
      }
    }
    script.onload = () => {
      if (spec.verifyOnLoad !== false && !spec.ready()) finish(new Error("Optional library did not initialize: " + name));
      else finish();
    };
    script.onerror = () => finish(new Error("Optional library could not be loaded: " + name));
    timer = setTimeout(() => finish(new Error("Optional library load timed out: " + name)), 30000);
    try { document.head.append(script); }
    catch (error) { finish(error); }
    return promise;
  }

  window.OrbivyxLibraries = Object.freeze({ load });
})();

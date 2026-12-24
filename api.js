/* ============================================================
   api.js — rute CRUD pentru courses, notes, tasks, resources.
   v0.1.6: adăugate rute pentru portofel StudyPoints (SP) și shop
   (catalog, cumpărare, echipare temă/cadru, bonus zilnic, "vizionare
   reclamă" simulată, pachete SP simulate — fără plăți reale încă).
   Restul rutelor neschimbat față de v0.1.5.
   ============================================================ */

const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const https = require("https");
const http = require("http");
const dns = require("node:dns").promises;
const net = require("node:net");
const ipaddr = require("ipaddr.js");
const db = require("./db");
const { authMiddleware, publicUser } = require("./auth");



const router = express.Router();
router.use(authMiddleware);
require("./schedule-sharing").attachScheduleSharingRoutes(router, db.scheduleSharing);

const uploadDir = path.join(__dirname, "uploads");
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => cb(null, `${db.uid()}-${file.originalname}`)
  }),
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype !== "application/pdf") return cb(new Error("Doar fișiere PDF sunt acceptate."));
    cb(null, true);
  }
});

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 8 * 1024 * 1024
  },
  fileFilter: (req, file, cb) => {
    const allowed = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf"
    ];

    if (!allowed.includes(file.mimetype)) {
      return cb(new Error("Încarcă o imagine JPG/PNG/WebP sau un document PDF."));
    }

    cb(null, true);
  }
});

/* ===================== SETĂRI UTILIZATOR ===================== */
router.get("/settings", async (req, res) => {
  const user = await db.findUserByIdPg(req.userId);
  res.json(publicUser(user));
});

router.put("/settings", async (req, res) => {
  const {
    moodleIcsUrl,
    reminderHoursBefore,
    educationLevel,
    studyGroup,
    studySubgroup,
    className,
        scheduleOnboardingDismissed,
    language,
    weekParityAnchorDate,
    weekParityAnchor
  } = req.body;

  const patch = {};
  if (moodleIcsUrl !== undefined) {

  if (!moodleIcsUrl) {

    patch.moodle_ics_url = null;

  } else {

    try {

      if (
        typeof moodleIcsUrl !== "string" ||
        moodleIcsUrl.length > 4096
      ) {
        throw new Error("URL-ul Moodle nu este valid.");
      }

      const validatedUrl = validateMoodleUrl(
        moodleIcsUrl.trim()
      );

      patch.moodle_ics_url = validatedUrl.href;

    } catch (error) {

      return res.status(400).json({
        error: error.message
      });

    }
  }
}
  if (Array.isArray(reminderHoursBefore)) patch.reminder_hours_before = reminderHoursBefore;

  if (educationLevel && ["facultate", "liceu", "scoala"].includes(educationLevel)) {
    patch.education_level = educationLevel;
  }

  if (studyGroup !== undefined) patch.study_group = studyGroup || null;
  if (studySubgroup !== undefined) patch.study_subgroup = studySubgroup || null;
  if (className !== undefined) patch.class_name = className || null;
  if (scheduleOnboardingDismissed !== undefined) {
    patch.schedule_onboarding_dismissed = Boolean(scheduleOnboardingDismissed);
  }

  if (language && ["ro", "en"].includes(language)) patch.language = language;

    if (weekParityAnchorDate !== undefined || weekParityAnchor !== undefined) {
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(String(weekParityAnchorDate || ""));
    const validParity = ["odd", "even"].includes(weekParityAnchor);

    if (validDate && validParity) {
      patch.week_parity_anchor_date = weekParityAnchorDate;
      patch.week_parity_anchor = weekParityAnchor;
    } else if (weekParityAnchorDate === null && weekParityAnchor === null) {
      patch.week_parity_anchor_date = null;
      patch.week_parity_anchor = null;
    } else {
      return res.status(400).json({ error: "Săptămâna de referință nu este validă." });
    }
  }

  const updated = await db.updateUserPg(req.userId, patch);
  res.json(publicUser(updated));
});

/* ===================== WALLET (StudyPoints) ===================== */
router.get("/wallet", async (req, res) => {
  const wallet = await db.getWalletPg(req.userId);
  if (!wallet) return res.status(404).json({ error: "Utilizator inexistent." });
  res.json(wallet);
});
router.get("/wallet/packages", (req, res) => {
  res.json(db.getSPPackages());
});

router.post("/wallet/daily-bonus", async (req, res) => {
  const result = await db.claimDailyBonusPg(req.userId);
  if (result.error === "already_claimed") {
    return res.status(409).json({ error: "Ai revendicat deja bonusul de azi.", balance: result.balance });
  }
  if (result.error) return res.status(404).json({ error: result.error });
  res.json(result);
});
router.get("/wallet/transactions", async (req, res) => {
  const limit = Number(req.query.limit) || 50;

  const transactions = await db.listStudyPointsTransactionsPg(
    req.userId,
    limit
  );

  res.json({
    transactions
  });
});
router.post("/wallet/watch-ad", async (req, res) => {
  const result = await db.claimAdWatchPg(req.userId);
  if (result.error === "cooldown") {
    return res.status(429).json({ error: `Mai poți viziona una în ${result.remainingMin} min.`, remainingMin: result.remainingMin });
  }
  if (result.error) return res.status(404).json({ error: result.error });
  res.json(result);
});
router.post("/wallet/onboarding-reward", async (req, res) => {
  try {
    const { step } = req.body;
    const result = await db.claimOnboardingRewardPg(req.userId, step);

    if (result.error === "already_claimed") {
      return res.status(409).json({ error: "already_claimed", balance: result.balance });
    }

    if (result.error === "not_eligible") {
      return res.status(400).json({ error: "not_eligible" });
    }

    if (result.error) {
      return res.status(400).json({ error: result.error });
    }

    res.json(result);
  } catch (err) {
    console.error("POST /wallet/onboarding-reward error:", err);
    res.status(500).json({ error: "Eroare la acordarea recompensei." });
  }
});
router.post("/wallet/redeem-package", async (req, res) => {
  const { packageId } = req.body;
  const result = await db.redeemPackagePg(req.userId, packageId);
  if (result.error) return res.status(400).json({ error: result.error });
  res.json(result);
});

router.post("/wallet/activate-pro", async (req, res) => {
  try {
    const { planId } = req.body;

    const result = await db.activateProPg(
      req.userId,
      planId
    );

    if (result.error === "insufficient_funds") {
      return res.status(402).json({
        error: "Nu ai suficiente OrbitPoints.",
        needed: result.needed
      });
    }

    if (result.error) {
      return res.status(400).json({
        error: result.error
      });
    }

    res.json(result);
  } catch (err) {
    console.error("POST /wallet/activate-pro error:", err);

    res.status(500).json({
      error: "Eroare la activarea planului Pro."
    });
  }
});
/* Simulare de cumpărare pachet — fără procesare de plăți reale încă.
   Când vei conecta Stripe, acest endpoint devine cel apelat DUPĂ ce
   Stripe confirmă plata (webhook), nu direct din frontend. */

router.get("/wallet/pro-plans", (req, res) => {
  res.json(db.getProPlans());
});

/* ===================== SHOP ===================== */
router.get("/shop/catalog", (req, res) => {
  res.json(db.getShopCatalog());
});
router.post("/shop/purchase", async (req, res) => {
  const { itemId } = req.body;
  const result = await db.purchaseItemPg(req.userId, itemId);
  if (result.error === "already_owned") return res.status(409).json({ error: "Ai deja acest item." });
  if (result.error === "insufficient_funds") {
    return res.status(402).json({ error: `Îți mai sunt necesare ${result.needed} OP.`, needed: result.needed });
  }
  if (result.error) return res.status(404).json({ error: result.error });
  res.status(201).json(result);
});

router.post("/shop/equip", async (req, res) => {
  const { itemId } = req.body;
  const result = await db.equipItemPg(req.userId, itemId);
  if (result.error === "not_owned") return res.status(403).json({ error: "Nu deții acest item." });
  if (result.error) return res.status(404).json({ error: result.error });
  res.json(result);
});

/* ===================== COURSES ===================== */

router.get("/courses", async (req, res) => {
  try {
    const courses = await db.listCoursesPg(req.userId);
    res.json(courses);
  } catch (err) {
    console.error("GET /courses error:", err);
    res.status(500).json({ error: "Eroare la încărcarea materiilor." });
  }
});

router.post("/courses", async (req, res) => {
  try {
    const { name, professor, color, period } = req.body;

    if (!name) {
      return res.status(400).json({
        error: "Nume materie necesar."
      });
    }

    const course = await db.insertCoursePg(req.userId, {
      name,
      professor,
      color,
      period
    });

    res.status(201).json(course);
  } catch (err) {
    console.error("POST /courses error:", err);
    res.status(500).json({ error: "Eroare la crearea materiei." });
  }
});

router.patch("/courses/:id", async (req, res) => {
  try {
    const course = await db.findCoursePg(
      req.params.id,
      req.userId
    );

    if (!course) {
      return res.status(404).json({
        error: "Materie inexistentă."
      });
    }

    const { name, professor, color, period } = req.body;
    const patch = {};

    if (name !== undefined) patch.name = name;
    if (professor !== undefined) patch.professor = professor;
    if (color !== undefined) patch.color = color;
    if (period !== undefined) patch.period = period;

    const updatedCourse = await db.updateCoursePg(
      req.params.id,
      req.userId,
      patch
    );

    res.json(updatedCourse);
  } catch (err) {
    console.error("PATCH /courses/:id error:", err);
    res.status(500).json({
      error: "Eroare la actualizarea materiei."
    });
  }
});

router.delete("/courses/:id", async (req, res) => {
  try {
    const removedResources = await db.deleteCoursePg(
      req.params.id,
      req.userId
    );

    if (!removedResources) {
      return res.status(404).json({
        error: "Materie inexistentă."
      });
    }

    removedResources.forEach((resource) => {
      const filePath = path.join(uploadDir, resource.filename);

      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    });

    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /courses/:id error:", err);
    res.status(500).json({
      error: "Eroare la ștergerea materiei."
    });
  }
});
/* ===================== GRADING (note ponderate) ===================== */

router.post(
  "/courses/:courseId/grading-categories",
  async (req, res) => {
    try {
      const { name, weight } = req.body;

      if (!name || weight === undefined) {
        return res.status(400).json({
          error: "Nume și pondere necesare."
        });
      }

      const course = await db.addGradingCategoryPg(
        req.params.courseId,
        req.userId,
        { name, weight }
      );

      if (course?.error === "invalid_weight") {
        return res.status(400).json({
          error: "Ponderea trebuie să fie un număr pozitiv."
        });
      }

      if (course?.error === "weight_exceeds_total") {
        return res.status(400).json({
          error: `Mai poți adăuga cel mult ${course.remainingWeight}% pondere.`
        });
      }

      if (!course) {
        return res.status(404).json({
          error: "Materie inexistentă."
        });
      }

      res.status(201).json(course);
    } catch (err) {
      console.error("POST grading category error:", err);

      res.status(500).json({
        error: "Eroare la adăugarea categoriei."
      });
    }
  }
);

router.patch(
  "/courses/:courseId/grading-categories/:categoryId",
  async (req, res) => {
    try {
      const course = await db.updateGradingCategoryPg(
        req.params.courseId,
        req.userId,
        req.params.categoryId,
        req.body
      );

      if (!course) {
        return res.status(404).json({
          error: "Categorie sau materie inexistentă."
        });
      }

      res.json(course);
    } catch (err) {
      console.error("PATCH grading category error:", err);
      res.status(500).json({
        error: "Eroare la actualizarea categoriei."
      });
    }
  }
);

router.delete(
  "/courses/:courseId/grading-categories/:categoryId",
  async (req, res) => {
    try {
      const course = await db.deleteGradingCategoryPg(
        req.params.courseId,
        req.userId,
        req.params.categoryId
      );

      if (!course) {
        return res.status(404).json({
          error: "Categorie sau materie inexistentă."
        });
      }

      res.json(course);
    } catch (err) {
      console.error("DELETE grading category error:", err);
      res.status(500).json({
        error: "Eroare la ștergerea categoriei."
      });
    }
  }
);

router.post(
  "/courses/:courseId/grades",
  async (req, res) => {
    try {
      const {
        categoryId,
        label,
        value,
        maxValue
      } = req.body;

      if (!categoryId || value === undefined) {
        return res.status(400).json({
          error: "Categorie și notă necesare."
        });
      }

      const course = await db.addGradePg(
        req.params.courseId,
        req.userId,
        {
          categoryId,
          label,
          value,
          maxValue
        }
      );
      if (course?.error === "grade_out_of_range") {
        return res.status(400).json({
          error: `Nota trebuie să fie între 0 și ${course.maxValue}.`
        });
      }
      if (!course) {
        return res.status(404).json({
          error: "Materie sau categorie inexistentă."
        });
      }

      res.status(201).json(course);
    } catch (err) {
      console.error("POST grade error:", err);
      res.status(500).json({
        error: "Eroare la adăugarea notei."
      });
    }
  }
);

router.delete(
  "/courses/:courseId/grades/:gradeId",
  async (req, res) => {
    try {
      const course = await db.deleteGradePg(
        req.params.courseId,
        req.userId,
        req.params.gradeId
      );

      if (!course) {
        return res.status(404).json({
          error: "Notă sau materie inexistentă."
        });
      }

      res.json(course);
    } catch (err) {
      console.error("DELETE grade error:", err);
      res.status(500).json({
        error: "Eroare la ștergerea notei."
      });
    }
  }
);
/* ===================== NOTES (notebook) ===================== */
router.get("/notes", async (req, res) => {
  try {
    const notes = await db.listNotesPg(req.userId);
    res.json(notes);
  } catch (err) {
    console.error("GET notes error:", err);
    res.status(500).json({
      error: "Eroare la încărcarea notițelor."
    });
  }
});


router.post("/notes", async (req, res) => {
  try {
    const note = await db.insertNotePg(req.userId);
    res.status(201).json(note);
  } catch (err) {
    console.error("POST note error:", err);
    res.status(500).json({
      error: "Eroare la crearea notiței."
    });
  }
});


router.put("/notes/:id", async (req, res) => {
  try {
    const updated = await db.updateNotePg(
      req.params.id,
      req.userId,
      req.body
    );

    if (!updated) {
      return res.status(404).json({
        error: "Notiță inexistentă."
      });
    }

    res.json(updated);
  } catch (err) {
    console.error("PUT note error:", err);
    res.status(500).json({
      error: "Eroare la salvarea notiței."
    });
  }
});


router.delete("/notes/:id", async (req, res) => {
  try {
    await db.deleteNotePg(
      req.params.id,
      req.userId
    );

    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE note error:", err);
    res.status(500).json({
      error: "Eroare la ștergerea notiței."
    });
  }
});
/* ===================== TASKS ===================== */
router.get("/tasks", async (req, res) => {
  const tasks = await db.listTasksPg(req.userId);
  res.json(tasks);
});


router.post("/tasks", async (req, res) => {
  const { title, courseId, type, due } = req.body;

  if (!title || !due) {
    return res.status(400).json({
      error: "Titlu și dată necesare."
    });
  }

  const task = await db.insertTaskPg(req.userId, {
    title,
    courseId,
    type,
    due
  });

  res.status(201).json(task);
});


router.post("/tasks/import-ics", async (req, res) => {
  const { events, courseId } = req.body;

  if (!Array.isArray(events) || events.length === 0) {
    return res.status(400).json({
      error: "Niciun eveniment de importat."
    });
  }

  const inserted = await db.bulkInsertTasksPg(
    req.userId,
    events,
    courseId
  );

  res.status(201).json({
    imported: inserted.length,
    skipped: events.length - inserted.length
  });
});
/* ============================================================
   MOODLE — SECURE CALENDAR FETCH
   ============================================================ */

const MOODLE_MAX_REDIRECTS = 3;
const MOODLE_MAX_BYTES = 5 * 1024 * 1024;
const MOODLE_TIMEOUT_MS = 15000;


/* Acceptăm exclusiv adrese IP publice */

function isPublicMoodleAddress(address) {
  try {
    const parsed = ipaddr.process(address);

    return (
  parsed.range() === "unicast" &&
  parsed.toString() !== "168.63.129.16"
);

  } catch {
    return false;
  }
}


/* Validarea URL-ului */

function validateMoodleUrl(rawUrl) {
  let url;

  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("URL-ul Moodle nu este valid.");
  }

  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Protocolul URL nu este permis.");
  }

  if (url.username || url.password) {
    throw new Error("URL-ul nu poate conține date de autentificare.");
  }

  const allowedPort =
    url.protocol === "https:" ? "443" : "80";

  if (url.port && url.port !== allowedPort) {
    throw new Error("Portul URL nu este permis.");
  }

  const hostname = url.hostname
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "")
    .toLowerCase();

  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new Error("Destinația URL nu este permisă.");
  }

  if (
    net.isIP(hostname) &&
    !isPublicMoodleAddress(hostname)
  ) {
    throw new Error("Adresele IP interne nu sunt permise.");
  }

  return url;
}


/* Rezolvăm și verificăm adresele DNS */

async function resolveMoodleAddress(hostname) {

  hostname = hostname.replace(/^\[|\]$/g, "");

  if (net.isIP(hostname)) {

    if (!isPublicMoodleAddress(hostname)) {
      throw new Error("Destinația IP nu este permisă.");
    }

    return {
      address: hostname,
      family: net.isIP(hostname)
    };
  }

  const addresses = await dns.lookup(hostname, {
    all: true
  });

  if (!addresses.length) {
    throw new Error("Serverul Moodle nu a fost găsit.");
  }

  if (
    addresses.some(
      entry => !isPublicMoodleAddress(entry.address)
    )
  ) {
    throw new Error("Serverul indică o adresă IP nepermisă.");
  }

  return addresses.find(entry => entry.family === 4)
    || addresses[0];
}


/* Descărcare securizată */

async function fetchText(
  rawUrl,
  redirects = 0,
  deadline = Date.now() + MOODLE_TIMEOUT_MS
) {

  if (redirects > MOODLE_MAX_REDIRECTS) {
    throw new Error("Prea multe redirecționări.");
  }

  const url = validateMoodleUrl(rawUrl);

  const dnsTimeRemaining = deadline - Date.now();

  if (dnsTimeRemaining <= 0) {
    throw new Error("Conexiunea Moodle a expirat.");
  }

  let dnsTimer;

  const destination = await Promise.race([
    resolveMoodleAddress(url.hostname),

    new Promise((_, reject) => {
      dnsTimer = setTimeout(() => {
        reject(new Error("Rezolvarea DNS a expirat."));
      }, dnsTimeRemaining);
    })
  ]).finally(() => clearTimeout(dnsTimer));

  const remainingTime = deadline - Date.now();

  if (remainingTime <= 0) {
    throw new Error("Conexiunea Moodle a expirat.");
  }

  const transport =
    url.protocol === "https:" ? https : http;

  return new Promise((resolve, reject) => {

    const request = transport.get(
      url,
      {
        agent: false,

        family: destination.family,

        autoSelectFamily: false,

        headers: {
          "User-Agent": "Orbivyx Calendar Sync",
          "Accept": "text/calendar, text/plain, */*",
          "Accept-Encoding": "identity"
        },

        lookup: (_hostname, options, callback) => {

          if (options?.all) {
            callback(null, [destination]);
          } else {
            callback(
              null,
              destination.address,
              destination.family
            );
          }

        }
      },

      (response) => {

        const status = response.statusCode;

        if (
          [301, 302, 303, 307, 308].includes(status) &&
          response.headers.location
        ) {

          response.destroy();

          let nextUrl;

          try {

            nextUrl = new URL(
              response.headers.location,
              url
            );

            if (
              url.protocol === "https:" &&
              nextUrl.protocol !== "https:"
            ) {
              throw new Error(
                "Redirecționarea către HTTP nu este permisă."
              );
            }

          } catch (error) {
            reject(error);
            return;
          }

          resolve(
            fetchText(
              nextUrl.href,
              redirects + 1,
              deadline
            )
          );

          return;
        }

        if (status !== 200) {

          response.destroy();

          reject(new Error(
            `Moodle a răspuns cu status ${status}.`
          ));

          return;
        }

        const contentLength = Number(
          response.headers["content-length"] || 0
        );

        if (contentLength > MOODLE_MAX_BYTES) {

          response.destroy();

          reject(new Error(
            "Calendarul Moodle este prea mare."
          ));

          return;
        }

        const chunks = [];
        let receivedBytes = 0;

        response.on("data", chunk => {

          receivedBytes += chunk.length;

          if (receivedBytes > MOODLE_MAX_BYTES) {

            response.destroy();

            reject(new Error(
              "Calendarul depășește limita permisă."
            ));

            return;
          }

          chunks.push(chunk);

        });

        response.on("end", () => {

          resolve(
            Buffer.concat(chunks).toString("utf8")
          );

        });

        response.on("error", reject);

        response.on("aborted", () => {
          reject(new Error(
            "Descărcarea calendarului a fost întreruptă."
          ));
        });

      }
    );

    const timeout = setTimeout(() => {

      request.destroy(
        new Error("Conexiunea Moodle a expirat.")
      );

    }, remainingTime);

    request.on("error", reject);

    request.on("close", () => {
      clearTimeout(timeout);
    });

  });
}

function parseICS(text) {
  const events = [];
  const blocks = text.split("BEGIN:VEVENT").slice(1);
  blocks.forEach((block) => {
    const summaryMatch = block.match(/SUMMARY:(.+)/);
    const dtstartMatch = block.match(/DTSTART[^:]*:(\d{4})(\d{2})(\d{2})/);
    if (summaryMatch && dtstartMatch) {
      const [, y, m, d] = dtstartMatch;
      events.push({ title: summaryMatch[1].trim().replace(/\\,/g, ","), due: `${y}-${m}-${d}` });
    }
  });
  return events;
}

router.post("/tasks/sync-moodle", async (req, res) => {
  const user = await db.findUserByIdPg(req.userId);
  const { courseId } = req.body;
  if (!user.moodle_ics_url) {
    return res.status(400).json({ error: "Nu ai salvat încă un URL de calendar Moodle în Setări." });
  }
  try {
    const text = await fetchText(user.moodle_ics_url);
    if (!text.includes("BEGIN:VEVENT")) {
      return res.status(400).json({ error: "Răspunsul de la Moodle nu conține un calendar valid." });
    }
    const events = parseICS(text);
    const inserted = await db.bulkInsertTasksPg(
      req.userId,
      events,
      courseId
    );
    res.json({ imported: inserted.length, skipped: events.length - inserted.length, total: events.length });
  } catch (err) {
    res.status(502).json({ error: `Nu am putut contacta Moodle: ${err.message}` });
  }
});

router.patch("/tasks/:id", async (req, res) => {
  try {
    const task = await db.findTaskPg(
      req.params.id,
      req.userId
    );

    if (!task) {
      return res.status(404).json({
        error: "Task inexistent."
      });
    }

    const newStatus = req.body.status || task.status;

    const updated = await db.updateTaskStatusPg(
      req.params.id,
      req.userId,
      newStatus
    );

    let spResult = null;

    if (newStatus === "done" && task.status !== "done") {
      spResult = await db.awardTaskOnTimeIfEligiblePg(
        req.params.id,
        req.userId
      );
    }

    res.json({
      ...updated,
      spAwardedNow: spResult
    });
  } catch (err) {
    console.error("PATCH task error:", err);

    res.status(500).json({
      error: "Eroare la actualizarea task-ului."
    });
  }
});


router.delete("/tasks/:id", async (req, res) => {
  try {
    await db.deleteTaskPg(
      req.params.id,
      req.userId
    );

    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE task error:", err);

    res.status(500).json({
      error: "Eroare la ștergerea task-ului."
    });
  }
});
/* ===================== ATTENDANCE (absence tracker) ===================== */

const ATTENDANCE_ALERT_THRESHOLD = 75;

router.post(
  "/courses/:courseId/attendance/:type",
  async (req, res) => {
    try {
      const { type } = req.params;

      if (!["present", "absent"].includes(type)) {
        return res.status(400).json({
          error: "Tip invalid."
        });
      }

      const course = await db.recordAttendancePg(
        req.params.courseId,
        req.userId,
        type
      );

      if (!course) {
        return res.status(404).json({
          error: "Materie inexistentă."
        });
      }

      res.json(course);
    } catch (err) {
      console.error("POST attendance error:", err);
      res.status(500).json({
        error: "Eroare la înregistrarea prezenței."
      });
    }
  }
);

router.post(
  "/courses/:courseId/attendance/:type/undo",
  async (req, res) => {
    try {
      const { type } = req.params;

      if (!["present", "absent"].includes(type)) {
        return res.status(400).json({
          error: "Tip invalid."
        });
      }

      const course = await db.undoLastAttendancePg(
        req.params.courseId,
        req.userId,
        type
      );

      if (!course) {
        return res.status(404).json({
          error: "Materie inexistentă."
        });
      }

      res.json(course);
    } catch (err) {
      console.error("POST attendance undo error:", err);
      res.status(500).json({
        error: "Eroare la anularea prezenței."
      });
    }
  }
);

router.post(
  "/courses/:courseId/attendance/reset",
  async (req, res) => {
    try {
      const course = await db.resetAttendancePg(
        req.params.courseId,
        req.userId
      );

      if (!course) {
        return res.status(404).json({
          error: "Materie inexistentă."
        });
      }

      res.json(course);
    } catch (err) {
      console.error("POST attendance reset error:", err);
      res.status(500).json({
        error: "Eroare la resetarea prezenței."
      });
    }
  }
);

router.get(
  "/attendance/overview",
  async (req, res) => {
    try {
      const courses = await db.listCoursesPg(req.userId);

      const overview = courses.map((course) => {
        const attendance = course.attendance || {
          present: 0,
          absent: 0
        };

        const total =
          attendance.present + attendance.absent;

        const percent =
          total > 0
            ? (attendance.present / total) * 100
            : null;

        return {
          id: course.id,
          name: course.name,
          color: course.color,
          present: attendance.present,
          absent: attendance.absent,
          total,
          percent,
          belowThreshold:
            percent !== null &&
            percent < ATTENDANCE_ALERT_THRESHOLD
        };
      });

      res.json({
        threshold: ATTENDANCE_ALERT_THRESHOLD,
        courses: overview
      });
    } catch (err) {
      console.error("GET attendance overview error:", err);
      res.status(500).json({
        error: "Eroare la încărcarea prezențelor."
      });
    }
  }
);
/* ===================== ATTENDANCE TRACKER 2.0 ===================== */

function normalizeAttendanceActivityType(value) {
  if (typeof value !== "string") return null;

  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

  if (!normalized || normalized.length > 64) {
    return null;
  }

  if (!/^[\p{L}\p{M}\p{N} _-]+$/u.test(normalized)) {
    return null;
  }

  if (normalized === "laborator") return "lab";

return normalized;
}

function isAttendanceInteger(value, minimum) {
  return (
    Number.isInteger(value) &&
    value >= minimum &&
    value <= 2147483647
  );
}


/* GET ATTENDANCE RULES */

router.get("/attendance/v2/rules", async (req, res) => {
  try {
    const rules = await db.listAttendanceRulesPg(req.userId);

    res.json({ rules });

  } catch (err) {
    console.error("GET Attendance V2 rules error:", err);

    res.status(500).json({
      error: "Eroare la încărcarea regulilor de prezență."
    });
  }
});


/* CREATE OR UPDATE ATTENDANCE RULE */

router.put(
  "/attendance/v2/courses/:courseId/rules",

  async (req, res) => {
    try {
      const {
        activityType,
        totalSessions,
        minPresent,
        recoveryAllowed,
        requiredForExam
      } = req.body || {};

      const normalizedType =
        normalizeAttendanceActivityType(activityType);

      if (!normalizedType) {
        return res.status(400).json({
          error: "Tipul activității nu este valid."
        });
      }

      if (
        totalSessions !== null &&
        !isAttendanceInteger(totalSessions, 1)
      ) {
        return res.status(400).json({
          error: "Numărul total de ședințe nu este valid."
        });
      }

      if (
        minPresent !== null &&
        !isAttendanceInteger(minPresent, 0)
      ) {
        return res.status(400).json({
          error: "Numărul minim de prezențe nu este valid."
        });
      }

      if (
        totalSessions !== null &&
        minPresent !== null &&
        minPresent > totalSessions
      ) {
        return res.status(400).json({
          error: "Prezențele minime depășesc totalul ședințelor."
        });
      }

      if (
        typeof recoveryAllowed !== "boolean" ||
        typeof requiredForExam !== "boolean"
      ) {
        return res.status(400).json({
          error: "Opțiunile de prezență nu sunt valide."
        });
      }

      if (requiredForExam && minPresent === null) {
        return res.status(400).json({
          error: "Configurează pragul minim necesar pentru examen."
        });
      }

      const rule = await db.saveAttendanceRulePg(
        req.userId,
        req.params.courseId,
        {
          activityType: normalizedType,
          totalSessions,
          minPresent,
          recoveryAllowed,
          requiredForExam
        }
      );

      if (!rule) {
        return res.status(404).json({
          error: "Materie inexistentă."
        });
      }

      res.json({
        ok: true,
        rule
      });

    } catch (err) {
      console.error("PUT Attendance V2 rule error:", err);

      res.status(500).json({
        error: "Eroare la salvarea regulii de prezență."
      });
    }
  }
);


/* DELETE ATTENDANCE RULE */

router.delete(
  "/attendance/v2/rules/:id",

  async (req, res) => {
    try {
      const deleted = await db.deleteAttendanceRulePg(
        req.userId,
        req.params.id
      );

      if (!deleted) {
        return res.status(404).json({
          error: "Regulă de prezență inexistentă."
        });
      }

      res.json({ ok: true });

    } catch (err) {
      console.error("DELETE Attendance V2 rule error:", err);

      res.status(500).json({
        error: "Eroare la ștergerea regulii de prezență."
      });
    }
  }
);
/* ===================== ATTENDANCE V2 SESSIONS ===================== */

function isValidAttendanceDate(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith("0000")
  ) {
    return false;
  }

  const date = new Date(value + "T00:00:00Z");

  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

function attendanceToday() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Bucharest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts.map(part => [part.type, part.value])
  );

  return `${values.year}-${values.month}-${values.day}`;
}

function isValidAttendanceTime(value) {
  return (
    typeof value === "string" &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
  );
}


/* GET SESSIONS */

router.get("/attendance/v2/sessions", async (req, res) => {
  try {
    const courseId = req.query.courseId ?? null;

    if (
      courseId !== null &&
      (typeof courseId !== "string" || !courseId)
    ) {
      return res.status(400).json({
        error: "Materia nu este validă."
      });
    }

    const sessions = await db.listAttendanceSessionsPg(
      req.userId,
      courseId
    );

    res.json({ sessions });

  } catch (err) {
    console.error("GET Attendance V2 sessions error:", err);

    res.status(500).json({
      error: "Eroare la încărcarea istoricului prezențelor."
    });
  }
});


/* REGISTER ATTENDANCE SESSION */

router.post(
  "/attendance/v2/courses/:courseId/sessions",

  async (req, res) => {
    try {
      const courseId = req.params.courseId;

      const {
        scheduleEntryId = null,
        sessionDate,
        status,
        notes = ""
      } = req.body || {};

      let {
        activityType,
        startTime,
        endTime = null
      } = req.body || {};

      if (!["present", "absent"].includes(status)) {
        return res.status(400).json({
          error: "Statusul prezenței nu este valid."
        });
      }

      if (!isValidAttendanceDate(sessionDate)) {
        return res.status(400).json({
          error: "Data ședinței nu este validă."
        });
      }

      if (sessionDate > attendanceToday()) {
        return res.status(400).json({
          error: "Nu poți înregistra prezențe în viitor."
        });
      }

      if (
        typeof notes !== "string" ||
        notes.length > 1000
      ) {
        return res.status(400).json({
          error: "Observațiile nu sunt valide."
        });
      }

      const course = await db.findCoursePg(
        courseId,
        req.userId
      );

      if (!course) {
        return res.status(404).json({
          error: "Materie inexistentă."
        });
      }

      let title = course.name;

      /* Prezență înregistrată din orar */

      if (scheduleEntryId !== null) {

        if (
          typeof scheduleEntryId !== "string" ||
          !scheduleEntryId
        ) {
          return res.status(400).json({
            error: "Activitatea din orar nu este validă."
          });
        }

        const entry = await db.findScheduleEntryPg(
          scheduleEntryId,
          req.userId
        );

        if (!entry || entry.course_id !== courseId) {
          return res.status(404).json({
            error: "Activitate inexistentă."
          });
        }

        const weekday = new Date(
          sessionDate + "T00:00:00Z"
        ).getUTCDay();

        if (weekday !== Number(entry.day)) {
          return res.status(400).json({
            error: "Data nu corespunde zilei din orar."
          });
        }

        activityType = entry.type;
        startTime = entry.startTime;
        endTime = entry.endTime;
        title = entry.title || course.name;
      }

      /* Validare comună */

      activityType =
        normalizeAttendanceActivityType(activityType);

      if (!activityType) {
        return res.status(400).json({
          error: "Tipul activității nu este valid."
        });
      }

      if (!isValidAttendanceTime(startTime)) {
        return res.status(400).json({
          error: "Ora de început nu este validă."
        });
      }

      if (
        endTime !== null &&
        (
          !isValidAttendanceTime(endTime) ||
          endTime <= startTime
        )
      ) {
        return res.status(400).json({
          error: "Ora de sfârșit nu este validă."
        });
      }

      const session = await db.insertAttendanceSessionPg(
        req.userId,
        courseId,
        {
          scheduleEntryId,
          activityType,
          sessionDate,
          startTime,
          endTime,
          title,
          status,
          notes: notes.trim()
        }
      );

      if (!session) {
        return res.status(409).json({
          error: "Ședința există deja sau materia nu mai este disponibilă.",
          code: "session_conflict"
        });
      }

      res.status(201).json({
        ok: true,
        session
      });

    } catch (err) {
      console.error("POST Attendance V2 session error:", err);

      res.status(500).json({
        error: "Eroare la înregistrarea prezenței."
      });
    }
  }
);


/* UPDATE SESSION */

router.patch(
  "/attendance/v2/sessions/:id",

  async (req, res) => {
    try {
      const {
        status,
        notes = null
      } = req.body || {};

      if (!["present", "absent"].includes(status)) {
        return res.status(400).json({
          error: "Statusul prezenței nu este valid."
        });
      }

      if (
        notes !== null &&
        (
          typeof notes !== "string" ||
          notes.length > 1000
        )
      ) {
        return res.status(400).json({
          error: "Observațiile nu sunt valide."
        });
      }

      const session = await db.updateAttendanceSessionPg(
        req.userId,
        req.params.id,
        status,
        notes === null ? null : notes.trim()
      );

      if (!session) {
        return res.status(404).json({
          error: "Ședință inexistentă."
        });
      }

      res.json({
        ok: true,
        session
      });

    } catch (err) {

      if (err.code === "23503") {
        return res.status(409).json({
          error: "Anulează mai întâi recuperarea acestei absențe."
        });
      }

      console.error("PATCH Attendance V2 session error:", err);

      res.status(500).json({
        error: "Eroare la actualizarea prezenței."
      });
    }
  }
);


/* DELETE SESSION */

router.delete(
  "/attendance/v2/sessions/:id",

  async (req, res) => {
    try {
      const deleted = await db.deleteAttendanceSessionPg(
        req.userId,
        req.params.id
      );

      if (!deleted) {
        return res.status(404).json({
          error: "Ședință inexistentă."
        });
      }

      res.json({ ok: true });

    } catch (err) {
      console.error("DELETE Attendance V2 session error:", err);

      res.status(500).json({
        error: "Eroare la ștergerea înregistrării."
      });
    }
  }
);
/* ===================== SMART RECOVERY SYSTEM ===================== */

router.post(
  "/attendance/v2/sessions/:id/recovery",

  async (req, res) => {
    try {
      const sessionId = req.params.id;

      const {
        recoveryDate,
        notes = ""
      } = req.body || {};

      if (!isValidAttendanceDate(recoveryDate)) {
        return res.status(400).json({
          error: "Data recuperării nu este validă."
        });
      }

      if (recoveryDate > attendanceToday()) {
        return res.status(400).json({
          error: "Nu poți marca drept efectuată o recuperare din viitor."
        });
      }

      if (
        typeof notes !== "string" ||
        notes.length > 1000
      ) {
        return res.status(400).json({
          error: "Observațiile nu sunt valide."
        });
      }

      const result = await db.createAttendanceRecoveryPg(
        req.userId,
        sessionId,
        recoveryDate,
        notes.trim()
      );

      if (result.error === "session_not_found") {
        return res.status(404).json({
          error: "Ședință inexistentă."
        });
      }

      if (result.error === "session_not_absent") {
        return res.status(400).json({
          error: "Poți recupera doar o absență."
        });
      }

      if (result.error === "invalid_recovery_date") {
        return res.status(400).json({
          error: "Recuperarea nu poate fi anterioară absenței."
        });
      }

      if (result.error === "recovery_not_allowed") {
        return res.status(409).json({
          error: "Recuperarea nu este activată pentru această activitate."
        });
      }

      if (result.error === "already_recovered") {
        return res.status(409).json({
          error: "Această absență a fost deja recuperată."
        });
      }

      res.status(201).json(result);

    } catch (err) {
      console.error("POST Attendance recovery error:", err);

      res.status(500).json({
        error: "Eroare la înregistrarea recuperării."
      });
    }
  }
);


/* CANCEL RECOVERY */

router.delete(
  "/attendance/v2/sessions/:id/recovery",

  async (req, res) => {
    try {
      const deleted = await db.deleteAttendanceRecoveryPg(
        req.userId,
        req.params.id
      );

      if (!deleted) {
        return res.status(404).json({
          error: "Recuperare inexistentă."
        });
      }

      res.json({
        ok: true
      });

    } catch (err) {
      console.error("DELETE Attendance recovery error:", err);

      res.status(500).json({
        error: "Eroare la anularea recuperării."
      });
    }
  }
);
/* ===================== ATTENDANCE V2 ANALYTICS ===================== */

function calculateAttendanceStats(activity) {

  const {
    rule,
    present,
    absent,
    recovered
  } = activity;

  const totalSessions =
    rule?.totalSessions ?? null;

  const minPresent =
    rule?.minPresent ?? null;

  const recoveryAllowed =
    rule?.recoveryAllowed ?? false;

  const requiredForExam =
    rule?.requiredForExam ?? false;


  /* STATISTICI DE BAZĂ */

  const recorded = present + absent;

  const credited = present + recovered;

  const activeAbsences = absent - recovered;

  const configurationMismatch =
    totalSessions !== null &&
    recorded > totalSessions;


  /* CALCULAREA PRAGURILOR */

  const remainingSessions =
    totalSessions === null || configurationMismatch
      ? null
      : totalSessions - recorded;

  const remainingToMinimum =
    minPresent === null
      ? null
      : Math.max(0, minPresent - credited);

  const allowedAbsences =
    totalSessions === null || minPresent === null
      ? null
      : totalSessions - minPresent;

  const remainingAllowedAbsences =
    allowedAbsences === null || configurationMismatch
      ? null
      : Math.min(
          remainingSessions,
          Math.max(0, allowedAbsences - activeAbsences)
        );

  const excessAbsences =
    allowedAbsences === null || configurationMismatch
      ? null
      : Math.max(0, activeAbsences - allowedAbsences);


  /* PROCENTE */

  const attendancePercent =
    recorded > 0
      ? Math.round((present / recorded) * 100)
      : null;

  const creditedPercent =
    recorded > 0
      ? Math.round((credited / recorded) * 100)
      : null;

  const progressPercent =
    minPresent === null
      ? null
      : minPresent === 0
        ? 100
        : Math.min(
            100,
            Math.round((credited / minPresent) * 100)
          );


  /* SMART STATUS */

  let progressStatus = "in_progress";

  if (configurationMismatch) {

    progressStatus = "configuration_mismatch";

  } else if (minPresent === null) {

    progressStatus = "not_configured";

  } else if (remainingToMinimum === 0) {

    progressStatus = "target_met";

  } else if (
    remainingSessions !== null &&
    remainingToMinimum > remainingSessions
  ) {

    if (
      recoveryAllowed &&
      remainingToMinimum <= remainingSessions + activeAbsences
    ) {

      progressStatus = "recovery_needed";

    } else {

      progressStatus = "target_unreachable";

    }

  }


  /* EXAM ATTENDANCE STATUS */

  let examConditionStatus = "unknown";

  if (rule && !requiredForExam) {

    examConditionStatus = "not_required";

  } else if (
    requiredForExam &&
    minPresent !== null &&
    !configurationMismatch
  ) {

    examConditionStatus =
      credited >= minPresent
        ? "met"
        : "not_met";

  }


  return {
    activityType: activity.activityType,

    ruleId: rule?.id ?? null,
    ruleConfigured: Boolean(rule),

    totalSessions,
    minPresent,

    recoveryAllowed,
    requiredForExam,

    present,
    absent,
    recovered,
    credited,
    activeAbsences,
    recorded,

    remainingSessions,
    remainingToMinimum,
    allowedAbsences,
    remainingAllowedAbsences,
    excessAbsences,

    attendancePercent,
    creditedPercent,
    progressPercent,

    configurationMismatch,
    progressStatus,
    examConditionStatus
  };
}
/* GET SMART ATTENDANCE OVERVIEW */

router.get(
  "/attendance/v2/overview",

  async (req, res) => {

    try {

      const [
        courses,
        scheduleEntries,
        rules,
        sessions
      ] = await Promise.all([

        db.listCoursesPg(req.userId),

        db.listScheduleEntriesPg(req.userId),

        db.listAttendanceRulesPg(req.userId),

        db.listAttendanceSessionsPg(req.userId)

      ]);


      /* ORGANIZĂM DATELE PE MATERII */

      const courseMap = new Map();

      for (const course of courses) {

        courseMap.set(course.id, {
          id: course.id,
          name: course.name,
          color: course.color,
          period: course.period,

          legacyAttendance:
            course.attendance || {
              present: 0,
              absent: 0
            },

          activities: new Map()
        });

      }


      /* PREGĂTIM TIPURILE DE ACTIVITĂȚI */

      function getActivity(courseId, rawType) {

        const course = courseMap.get(courseId);

        if (!course) return null;

        const activityType =
          normalizeAttendanceActivityType(rawType);

        if (!activityType) return null;

        if (!course.activities.has(activityType)) {

          course.activities.set(activityType, {
            activityType,
            rule: null,
            present: 0,
            absent: 0,
            recovered: 0
          });

        }

        return course.activities.get(activityType);
      }


      /* ACTIVITĂȚI EXISTENTE ÎN ORAR */

      for (const entry of scheduleEntries) {

        getActivity(
          entry.course_id,
          entry.type
        );

      }


      /* REGULI CONFIGURATE */

      for (const rule of rules) {

        const activity = getActivity(
          rule.courseId,
          rule.activityType
        );

        if (activity) {
          activity.rule = rule;
        }

      }


      /* PREZENȚE, ABSENȚE ȘI RECUPERĂRI */

      for (const session of sessions) {

        const activity = getActivity(
          session.courseId,
          session.activityType
        );

        if (!activity) continue;

        if (session.status === "present") {

          activity.present++;

        } else if (session.status === "absent") {

          activity.absent++;

          if (session.recoveryDate) {
            activity.recovered++;
          }

        }

      }


      /* CALCUL FINAL */

      const overview = Array.from(
        courseMap.values()
      ).map(course => {

        const activities = Array.from(
          course.activities.values()
        ).map(calculateAttendanceStats);


        const requiredActivities =
          activities.filter(
            activity => activity.requiredForExam
          );


        let examAttendanceStatus = "not_required";

        if (
          requiredActivities.some(
            activity =>
              activity.examConditionStatus === "not_met"
          )
        ) {

          examAttendanceStatus = "not_met";

        } else if (
          activities.length === 0 ||
          activities.some(
            activity =>
              !activity.ruleConfigured ||
              activity.examConditionStatus === "unknown"
          )
        ) {

          examAttendanceStatus = "incomplete";

        } else if (requiredActivities.length > 0) {

          examAttendanceStatus = "met";

        }


        return {
          id: course.id,
          name: course.name,
          color: course.color,
          period: course.period,

          legacyAttendance: course.legacyAttendance,

          examAttendanceStatus,

          activities
        };

      });


      res.json({
        ok: true,
        courses: overview
      });


    } catch (err) {

      console.error(
        "GET Attendance V2 overview error:",
        err
      );

      res.status(500).json({
        error: "Eroare la calcularea statisticilor de prezență."
      });

    }

  }
);
/* ===================== FLASHCARDS ===================== */
router.post(
  "/courses/:courseId/flashcard-decks",
  async (req, res) => {
    try {
      const { name, cards } = req.body;

      const course = await db.addFlashcardDeckPg(
        req.params.courseId,
        req.userId,
        { name, cards }
      );

      if (!course) {
        return res.status(404).json({
          error: "Materie inexistentă."
        });
      }

      res.status(201).json(course);
    } catch (err) {
      console.error("POST flashcard deck error:", err);
      res.status(500).json({
        error: "Eroare la adăugarea deck-ului."
      });
    }
  }
);


router.delete(
  "/courses/:courseId/flashcard-decks/:deckId",
  async (req, res) => {
    try {
      const course = await db.deleteFlashcardDeckPg(
        req.params.courseId,
        req.userId,
        req.params.deckId
      );

      if (!course) {
        return res.status(404).json({
          error: "Materie sau deck inexistent."
        });
      }

      res.json(course);
    } catch (err) {
      console.error("DELETE flashcard deck error:", err);
      res.status(500).json({
        error: "Eroare la ștergerea deck-ului."
      });
    }
  }
);

router.post(
  "/courses/:courseId/flashcard-decks/:deckId/cards",
  async (req, res) => {
    try {
      const { front, back } = req.body;

      if (!front || !back) {
        return res.status(400).json({
          error: "Față și verso necesare."
        });
      }

      const course = await db.addFlashcardPg(
        req.params.courseId,
        req.userId,
        req.params.deckId,
        { front, back }
      );

      if (!course) {
        return res.status(404).json({
          error: "Materie sau deck inexistent."
        });
      }

      res.status(201).json(course);
    } catch (err) {
      console.error("POST flashcard error:", err);
      res.status(500).json({
        error: "Eroare la adăugarea cardului."
      });
    }
  }
);


router.delete(
  "/courses/:courseId/flashcard-decks/:deckId/cards/:cardId",
  async (req, res) => {
    try {
      const course = await db.deleteFlashcardPg(
        req.params.courseId,
        req.userId,
        req.params.deckId,
        req.params.cardId
      );

      if (!course) {
        return res.status(404).json({
          error: "Card inexistent."
        });
      }

      res.json(course);
    } catch (err) {
      console.error("DELETE flashcard error:", err);
      res.status(500).json({
        error: "Eroare la ștergerea cardului."
      });
    }
  }
);

/* Generare AI de flashcards — necesită cheie OpenAI salvată în Setări.
   Fără cheie, returnăm o eroare clară în loc să eșuăm silențios. */
router.post("/courses/:courseId/flashcard-decks/generate-ai", async (req, res) => {
  const user = await db.findUserByIdPg(req.userId);
  const openaiApiKey = process.env.OPENAI_API_KEY;

if (!openaiApiKey) {
  return res.status(500).json({
    error: "openai_not_configured",
    message: "Serviciul AI nu este configurat pe server."
  });
}
  const { topic, count } = req.body;
  if (!topic) return res.status(400).json({ error: "Subiectul e necesar." });
  const numCards = Math.min(Math.max(Number(count) || 8, 3), 20);

  try {
    const aiRes = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${openaiApiKey}`
      },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        messages: [
          { role: "system", content: "Generezi flashcards de studiu. Răspunde STRICT cu JSON valid: un array de obiecte {front, back}, fără text suplimentar." },
          { role: "user", content: `Generează ${numCards} flashcards despre: ${topic}. Limba: română.` }
        ],
        temperature: 0.7
      })
    });
    const aiData = await aiRes.json();
    if (!aiRes.ok) {
      return res.status(502).json({ error: `Eroare OpenAI: ${aiData.error?.message || "necunoscută"}` });
    }
    const raw = aiData.choices?.[0]?.message?.content || "[]";
    const cleaned = raw.replace(/```json|```/g, "").trim();
    let cards;
    try {
      cards = JSON.parse(cleaned);
    } catch {
      return res.status(502).json({ error: "Răspunsul AI nu a putut fi interpretat. Încearcă din nou." });
    }
    const course = await db.addFlashcardDeckPg(
      req.params.courseId,
      req.userId,
      { name: topic, cards }
    );
    if (!course) return res.status(404).json({ error: "Materie inexistentă." });
    res.status(201).json(course);
  } catch (err) {
    res.status(502).json({ error: `Nu am putut contacta OpenAI: ${err.message}` });
  }
});

/* ===================== RESOURCES (PDF upload real) ===================== */

router.post(
  "/courses/:courseId/resources",
  upload.single("file"),
  async (req, res) => {
    try {
      const course = await db.findCoursePg(
        req.params.courseId,
        req.userId
      );

      if (!course) {
        return res.status(404).json({
          error: "Materie inexistentă."
        });
      }

      if (!req.file) {
        return res.status(400).json({
          error: "Niciun fișier primit."
        });
      }

      const resource = await db.insertResourcePg(
        req.userId,
        req.params.courseId,
        {
          filename: req.file.filename,
          originalName: req.file.originalname,
          sizeKb: Math.round(req.file.size / 1024)
        }
      );

      res.status(201).json(resource);
    } catch (err) {
      console.error("POST resource error:", err);
      res.status(500).json({
        error: "Eroare la încărcarea fișierului."
      });
    }
  }
);

router.get(
  "/courses/:courseId/resources",
  async (req, res) => {
    try {
      const resources = await db.listResourcesPg(
        req.params.courseId,
        req.userId
      );

      if (resources === null) {
        return res.status(404).json({
          error: "Materie inexistentă."
        });
      }

      res.json(resources);
    } catch (err) {
      console.error("GET resources error:", err);
      res.status(500).json({
        error: "Eroare la încărcarea resurselor."
      });
    }
  }
);

router.get(
  "/resources/:id/download",
  async (req, res) => {
    try {
      const resource = await db.findResourcePg(
        req.params.id,
        req.userId
      );

      if (!resource) {
        return res.status(404).json({
          error: "Resursă inexistentă."
        });
      }

      res.download(
        path.join(uploadDir, resource.filename),
        resource.originalName
      );
    } catch (err) {
      console.error("GET resource download error:", err);
      res.status(500).json({
        error: "Eroare la descărcarea resursei."
      });
    }
  }
);
/* ===================== SCHEDULE (orar) ===================== */
//POST /schedule/scan/preview
//POST /schedule/scan/preview
router.post("/schedule/scan/preview", authMiddleware, uploadMemory.single("file"), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "no_file" });
  }

  const user = await db.findUserByIdPg(req.userId);
  const educationLevel = user?.education_level || "liceu";
  const isUniversity = educationLevel === "facultate";

  if (isUniversity) {
  return res.status(403).json({
    error: "university_scan_not_available",
    message: "Scanarea automată este disponibilă momentan pentru școală și liceu. Pentru facultate, poți adăuga activitățile manual."
  });
}


  const base64 = req.file.buffer.toString("base64");
  const mimeType = req.file.mimetype;
  const isPdf = mimeType === "application/pdf";

  console.log("Schedule scan upload:", {
    originalName: req.file.originalname,
    mimeType,
    size: req.file.size,
    isPdf
  });

  if (isPdf) {
    return res.status(400).json({
      error: "pdf_detected",
      message: "PDF-ul a fost primit corect. Urmează să activăm analizarea PDF-urilor."
    });
  }
  const openaiApiKey = process.env.OPENAI_API_KEY;

  if (!openaiApiKey) {
    return res.status(503).json({ error: "no_api_key" });
  }

  const validTypes = ["curs", "laborator", "seminar", "proiect", "ora", "altul"];
  const validParity = ["saptamanal", "saptamana-impara", "saptamana-pare"];

  function normalize(parsed, forceSchoolDefaults) {
    const courses = (parsed.courses || [])
      .filter((c) => c.name && typeof c.name === "string")
      .map((c) => ({
        name: String(c.name).trim(),
        professor: c.professor || null,
        color: c.color || "#5b5bf0"
      }));

    const entries = (parsed.entries || [])
      .filter((e) =>
        e.courseName &&
        typeof e.day === "number" &&
        e.day >= 0 && e.day <= 6 &&
        /^\d{2}:\d{2}$/.test(e.startTime) &&
        /^\d{2}:\d{2}$/.test(e.endTime)
      )
      .map((e) => ({
        courseName: String(e.courseName).trim(),
        day: e.day,
        startTime: e.startTime,
        endTime: e.endTime,
        room: e.room || "TBA",
        type: forceSchoolDefaults
          ? "ora"
          : (validTypes.includes(e.type) ? e.type : "altul"),
        parity: forceSchoolDefaults
          ? "saptamanal"
          : (validParity.includes(e.parity) ? e.parity : "saptamanal")
      }));

    return { courses, entries };
  }

  async function callOpenAI(promptText) {
    const messages = [
      {
        role: "user",
        content: [
          { type: "text", text: promptText },
          {
            type: "image_url",
            image_url: {
              url: `data:${mimeType};base64,${base64}`,
              detail: "high"
            }
          }
        ]
      }
    ];

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${openaiApiKey}`
      },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        messages,
        temperature: 0,
        max_tokens: 2500,
        response_format: { type: "json_object" }
      })
    });

    const data = await response.json();
    if (!response.ok) {
      console.error("OpenAI error:", data);
      throw new Error(data.error?.message || "openai_error");
    }

    const rawContent = data.choices?.[0]?.message?.content || "";
    const cleanJson = rawContent
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();

    try {
      return JSON.parse(cleanJson);
    } catch (error) {
      console.error("Nu s-a putut parsa JSON-ul de la OpenAI:", error, rawContent);
      return { courses: [], entries: [] };
    }
  }

  const baseRules = `
Return ONLY valid JSON with this exact shape:

{
  "courses": [
    { "name": "Course name", "professor": "Prof name or null", "color": "#5b5bf0" }
  ],
  "entries": [
    {
      "courseName": "Exact course name from courses",
      "day": 1,
      "startTime": "08:00",
      "endTime": "08:45",
      "room": "TBA",
      "type": "curs",
      "parity": "saptamanal"
    }
  ]
}

Rules:
- day: 0=Sunday, 1=Monday, 2=Tuesday, 3=Wednesday, 4=Thursday, 5=Friday, 6=Saturday
- type: curs|laborator|seminar|proiect|ora|altul
- parity: saptamanal|saptamana-impara|saptamana-pare
- If room is missing, use "TBA"
- If professor is missing, use null
- Use 24-hour time in HH:MM format
- Every course in "entries" must also appear in "courses" (deduplicated by name)
`;

 try {
  const prompt = `You are an exact timetable table parser for a SCHOOL or HIGH-SCHOOL timetable.

The image contains a timetable table.

The FIRST column contains time intervals.
The OTHER columns are days:
- Luni = day 1
- Marti = day 2
- Miercuri = day 3
- Joi = day 4
- Vineri = day 5

There is only ONE class.
There are NO university groups, subgroups, series, lectures, seminars,
laboratories, or odd/even week schedules.

IMPORTANT:
1. Inspect every non-empty cell in the timetable.
2. Every non-empty cell is one separate entry.
3. Repeated subjects must remain separate entries.
4. Do not move a subject to a different day.
5. Do not merge entries from different time slots.
6. Use the time interval shown in the first column of the same row.
7. If a cell is empty, do not create an entry.
8. Preserve the Romanian subject name as shown in the image.

For every entry ALWAYS use:
- "type": "ora"
- "parity": "saptamanal"
- "room": "TBA" unless a room is explicitly written.

Return ONLY valid JSON:

{
  "courses": [
    {
      "name": "Course name in Romanian",
      "professor": null,
      "color": "#5b5bf0"
    }
  ],
  "entries": [
    {
      "courseName": "Exact course name from courses",
      "day": 1,
      "startTime": "08:00",
      "endTime": "08:45",
      "room": "TBA",
      "type": "ora",
      "parity": "saptamanal"
    }
  ]
}`;

  const parsed = await callOpenAI(prompt);
  const result = normalize(parsed, true);

  console.log(
    "Entries by day (school/highschool):",
    result.entries.reduce((acc, entry) => {
      acc[entry.day] = (acc[entry.day] || 0) + 1;
      return acc;
    }, {})
  );

  return res.json({
    ...result,
    educationLevel,
    studyGroup: null
  });
} catch (err) {
  console.error("Eroare la scanarea orarului:", err);

  return res.status(502).json({
    error: "openai_error",
    message: err.message
  });
}
});

//POST /schedule/scan/confirm
router.post("/schedule/scan/confirm", authMiddleware, async (req, res) => {
  const { courses, entries } = req.body;

  if (!Array.isArray(courses) || !Array.isArray(entries)) {
    return res.status(400).json({ error: "invalid_payload" });
  }

  const createdCourses = [];
  const courseMap = new Map();

  // 1. Creăm materiile (sau le reutilizăm pe cele existente)
  const existingCourses = await db.listCoursesPg(req.userId);
  const existingByName = new Map(
    existingCourses.map((c) => [c.name.toLowerCase(), c])
  );

  for (const c of courses) {
    if (!c.name) continue;

    const key = c.name.toLowerCase();
    let course = existingByName.get(key);

    if (!course) {
      course = await db.insertCoursePg(req.userId, {
        name: c.name,
        professor: c.professor,
        color: c.color,
        period: null
      });
      createdCourses.push(course);
    }

    courseMap.set(c.name, course);
  }

  // 2. Inserăm intrările de orar
  const createdEntries = [];

  for (const e of entries) {
    const course = courseMap.get(e.courseName);
    if (!course) continue;

    const entry = await db.insertScheduleEntryPg(req.userId, {
      courseId: course.id,
      title: course.name,
      day: e.day,
      startTime: e.startTime,
      endTime: e.endTime,
      room: e.room,
      type: e.type,
      parity: e.parity,
      color: course.color
    });

    createdEntries.push(entry);
  }

  res.json({
    courses: createdCourses,
    entries: createdEntries
  });
});

router.get("/schedule", async (req, res) => {
  try {
    const entries = await db.listScheduleEntriesPg(req.userId);
    res.json(entries);
  } catch (err) {
    console.error("GET schedule error:", err);
    res.status(500).json({
      error: "Eroare la încărcarea orarului."
    });
  }
});
/* ===================== SMART SCHEDULE ===================== */
/* ===================== SCHEDULE EDITOR 3.0 ===================== */

router.post("/schedule/changes", async (req, res) => {

  try {

    const result = await db.saveScheduleChangesPg(
      req.userId,
      req.body
    );

    const errors = {

      invalid_payload: {
        status: 400,
        message: "Cererea de salvare este invalidă."
      },

      invalid_entry: {
        status: 400,
        message: "Una dintre activități conține date invalide."
      },

      duplicate_operation: {
        status: 400,
        message: "Există operațiuni duplicate."
      },

      user_not_found: {
        status: 404,
        message: "Utilizator inexistent."
      },

      schedule_conflict: {
        status: 409,
        message: "Orarul a fost modificat între timp. Reîncarcă orarul înainte de salvare."
      },

      duplicate_schedule_entry: {
        status: 409,
        message: "Una dintre modificări generează o activitate duplicată."
      }

    };

    if (result.error) {

      const details = errors[result.error];

      return res.status(details?.status || 400).json({
        error: details?.message || "Modificările nu au putut fi salvate.",
        code: result.error,
        entryId: result.entryId || null
      });

    }

    return res.status(200).json(result);

  } catch (error) {

    console.error(
      "POST /schedule/changes error:",
      error
    );

    return res.status(500).json({
      error: "Orarul nu a putut fi actualizat.",
      code: "schedule_changes_failed"
    });

  }

});
router.post("/schedule/bulk", async (req, res) => {
  try {

    const { entries } = req.body || {};

    const result = await db.bulkCreateSchedulePg(
      req.userId,
      entries
    );

    if (result.error === "invalid_entries") {
      return res.status(400).json({
        error: "Lista de activități este invalidă.",
        code: "invalid_entries"
      });
    }

    if (result.error === "invalid_entry") {
      return res.status(400).json({
        error: "Una dintre activități conține date invalide.",
        code: "invalid_entry"
      });
    }

    if (result.error === "user_not_found") {
      return res.status(404).json({
        error: "Utilizator inexistent.",
        code: "user_not_found"
      });
    }

    res.status(201).json(result);

  } catch (error) {

    console.error(
      "POST /schedule/bulk error:",
      error
    );

    res.status(500).json({
      error: "Activitățile nu au putut fi salvate.",
      code: "bulk_schedule_failed"
    });

  }
});
router.post("/schedule", async (req, res) => {
  try {
    const {
      courseId,
      title,
      day,
      startTime,
      endTime,
      room,
      type,
      parity,
      color
    } = req.body;

    if (
      day === undefined ||
      !startTime ||
      !endTime
    ) {
      return res.status(400).json({
        error: "Ziua și orele de început/sfârșit sunt necesare."
      });
    }

    const numericDay = Number(day);

    if (
      !Number.isInteger(numericDay) ||
      numericDay < 0 ||
      numericDay > 6
    ) {
      return res.status(400).json({
        error: "Ziua introdusă nu este validă."
      });
    }

    const entry = await db.insertScheduleEntryPg(req.userId, {
      courseId,
      title,
      day: numericDay,
      startTime,
      endTime,
      room,
      type,
      parity,
      color
    });

    res.status(201).json(entry);
  } catch (err) {
    console.error("POST schedule error:", err);
    res.status(500).json({
      error: "Eroare la crearea intrării de orar."
    });
  }
});

router.patch("/schedule/:id", async (req, res) => {
  try {
    const updated = await db.updateScheduleEntryPg(
      req.params.id,
      req.userId,
      req.body
    );

    if (!updated) {
      return res.status(404).json({
        error: "Intrare de orar inexistentă."
      });
    }

    res.json(updated);
  } catch (err) {
    console.error("PATCH schedule error:", err);
    res.status(500).json({
      error: "Eroare la actualizarea intrării de orar."
    });
  }
});

router.delete("/schedule/:id", async (req, res) => {
  try {
    const deleted = await db.deleteScheduleEntryPg(
      req.params.id,
      req.userId
    );

    if (!deleted) {
      return res.status(404).json({
        error: "Intrare de orar inexistentă."
      });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE schedule error:", err);
    res.status(500).json({
      error: "Eroare la ștergerea intrării de orar."
    });
  }
});

/* ===================== SUMMARY (rezumat pe semestru/modul) ===================== */
function weightedAverage(course) {
  const categories = course.gradingCategories || [];
  const grades = course.grades || [];
  let weightedSum = 0;
  let weightUsed = 0;
  categories.forEach((cat) => {
    const catGrades = grades.filter((g) => g.categoryId === cat.id);
    if (catGrades.length === 0) return;
    const catAvg = catGrades.reduce((sum, g) => sum + (g.value / (g.maxValue || 10)) * 10, 0) / catGrades.length;
    weightedSum += catAvg * cat.weight;
    weightUsed += cat.weight;
  });
  if (weightUsed === 0) return null;
  return weightedSum / weightUsed;
}

router.get("/summary/periods", async (req, res) => {
  const courses = await db.listCoursesPg(req.userId);
  const tasks = db.listTasks(req.userId);

  const periodsMap = {};
  courses.forEach((c) => {
    const key = c.period || "—";
    if (!periodsMap[key]) periodsMap[key] = { period: key, courses: [] };

    const avg = weightedAverage(c);
    const activeTasks = tasks.filter((t) => t.course_id === c.id && t.status !== "done").length;
    const doneTasks = tasks.filter((t) => t.course_id === c.id && t.status === "done").length;

    periodsMap[key].courses.push({
      id: c.id, name: c.name, color: c.color, average: avg,
      activeTasks, doneTasks
    });
  });

  const periods = Object.values(periodsMap).map((p) => {
    const withAvg = p.courses.filter((c) => c.average !== null);
    const overallAverage = withAvg.length
      ? withAvg.reduce((sum, c) => sum + c.average, 0) / withAvg.length
      : null;
    return { ...p, overallAverage };
  });

  res.json(periods);
});

module.exports = router;

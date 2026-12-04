/*
 * DC Rate Registry Calculator
 *
 * Sections (in order):
 *   1. State & constants
 *   2. Helpers (rounding, formatting)
 *   3. Units & land area
 *   4. Parties & shares
 *   5. Calculation
 *   6. Expenses & receipt details
 *   7. Print & copy summary
 *   8. State, autosave & saved cases
 *   9. Area calculator panel
 *  10. Event wiring & start-up (also exposes window.DCRC for tests.js)
 *
 * Everything lives inside one function so nothing leaks into the page.
 */
(function () {
    // ======================================================================
    // STATE & CONSTANTS
    // ======================================================================
    var $ = function (i) {
        return document.getElementById(i);
    };
    var fmt = function (n) {
        return "Rs " + Math.round(n).toLocaleString("en-PK");
    };
    var esc = function (s) {
        return String(s).replace(/[&<>\"]/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
        });
    };
    var finite = function (v) {
        return !isFinite(v) || v < 0 ? 0 : v;
    };
    // Read a number from text that may contain thousands separators ("1,500,000").
    var pn = function (t) {
        return finite(parseFloat(String(t).replace(/,/g, "")));
    };
    var num = function (i) {
        return pn($(i).value);
    };
    var mode = "pct";
    var summaryText = "";
    var summaryFn = null; // builds the summary text for a given "include who pays" choice
    var NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); // running inside the Android app
    var whoOpen = false;
    var DEF = { stamp: "p", ttip: "p", plra: "p", fee: "p", map: "s", c236: "s", k236: "p" };
    var payer = Object.assign({}, DEF);
    var IDS = ["rate", "rateUnit", "area", "areaUnit", "direct", "cons", "carea", "crate", "cdirect", "map", "ns", "nb", "fbr", "fbrUnit", "sqm", "mpk", "apk", "sd", "tt", "um", "pl", "plf", "plp", "c1", "c2", "k1", "k2", "fl", "fh", "fo"];
    var wd = null;
    var wasO = true;
    var prepping = false;
    var saveT;
    var caT = 0;
    var caMode = "conv";
    var lastTotal = 0; // grand total from the latest calculation (stored with saved cases)
    var savePaused = false; // true while the self-test page runs
    var calcReady = false; // calculator panel restored from storage?
    var calcT;

    // ======================================================================
    // HELPERS (rounding, formatting)
    // ======================================================================
    // Sarsahi -> whole sq ft (1 sarsahi = marla/9, rounded down; 4.5 sarsahi of a 272 sq ft marla = 136).
    function sSq(s, M) {
        return Math.floor(s * M / 9 + 1e-9);
    }
    // Sq ft -> total sarsahi, the inverse of sSq.
    function sarTotal(T, M) {
        var b = Math.floor(M / 9 + 1e-9);
        var e = (M - 9 * b) / 2;
        return b > 0 ? (T - e * Math.floor(T / (M / 2) + 1e-9)) / b : T / M * 9;
    }
    // Round UP to the next whole rupee (after trimming float noise).
    function cl(x) {
        return Math.ceil(Math.round(x * 1e4) / 1e4);
    }
    // Round to 4 decimals (area shown and used with at most 4 decimals).
    function r4(x) {
        return Math.round(x * 1e4) / 1e4;
    }
    // Split a rupee total by percentages: each share rounded up, last person adjusted so the parts add up.
    function alloc(total, ps) {
        var ok = Math.abs(ps.reduce(function (a, b) {
            return a + b;
        }, 0) - 100) <= 0.01;
        var r = ps.map(function (p) {
            return cl(total * p / 100);
        });
        if (ok && r.length) {
            var d = r.reduce(function (a, b) {
                return a + b;
            }, 0) - total;
            var l = r.length - 1;
            r[l] = Math.max(0, r[l] - d);
        }
        return r;
    }
    function f4(v) {
        return parseFloat(v.toFixed(4)).toLocaleString("en-PK", { maximumFractionDigits: 4 });
    }
    function ULAB(u) {
        return { sqft: "sq ft", sqyd: "sq yd" }[u] || u;
    }
    // Show thousands separators while typing; the caret stays next to the same digit.
    function fmtMoneyEl(el) {
        var v = el.value;
        var caret = el.selectionStart;
        var raw = v.replace(/[^\d.]/g, "");
        var dot = raw.indexOf(".");
        if (dot >= 0)
            raw = raw.slice(0, dot + 1) + raw.slice(dot + 1).replace(/\./g, "");
        var ip = dot >= 0 ? raw.slice(0, dot) : raw;
        var fp = dot >= 0 ? raw.slice(dot) : "";
        ip = ip.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
        var out = ip + fp;
        if (out === v)
            return;
        var keep = caret === null ? out.length : v.slice(0, caret).replace(/[^\d.]/g, "").length;
        el.value = out;
        var pos = 0;
        var seen = 0;
        while (pos < out.length && seen < keep) {
            if (/[\d.]/.test(out.charAt(pos)))
                seen++;
            pos++;
        }
        try {
            el.setSelectionRange(pos, pos);
        }
        catch (e) {
        }
    }
    function fmtAllMoney() {
        document.querySelectorAll("[data-money]").forEach(fmtMoneyEl);
    }
    function fN(v) {
        return parseFloat(v.toFixed(2)).toLocaleString("en-PK");
    }

    // ======================================================================
    // UNITS & LAND AREA
    // ======================================================================
    // Sq ft -> 'kanal-marla-sarsahi-sqft' text.
    function fmtKMSF(sq) {
        var u = units();
        var M = u.marla;
        var mk = num("mpk") || 20;
        var k = Math.floor(sq / u.kanal + 1e-9);
        var r = sq - k * u.kanal;
        var m = Math.floor(r / M + 1e-9);
        var rem = r - m * M;
        var s = Math.min(8, Math.floor(rem * 9 / M + 1e-9));
        while (s < 8 && sSq(s + 1, M) <= rem)
            s++;
        var f = parseFloat((rem - sSq(s, M)).toFixed(2));
        if (m >= mk) {
            k++;
            m = 0;
        }
        return k + "-" + m + "-" + s + "-" + f;
    }
    // Sq ft size of each unit, from the Area units settings.
    function units() {
        var m = num("sqm") || 272;
        var k = m * (num("mpk") || 20);
        return { sqft: 1, sqyd: 9, marla: m, kanal: k, acre: k * (num("apk") || 8) };
    }
    // Parse a manual 'kanal-marla-sqft' entry (e.g. 2-12-91) into sq ft.
    function manualSqft(t) {
        var p = String(t).split(/[\s\-\u2013\u2014,\/]+/).filter(function (x) {
            return x !== "";
        }).map(parseFloat);
        var u = units();
        if (!p.length || p.some(isNaN))
            return 0;
        return Math.max(0, (p[0] || 0) * u.kanal + (p[1] || 0) * u.marla + (p[2] || 0));
    }
    function AU() {
        var v = $("areaUnit").value;
        return v === "manual" ? "sqft" : v;
    }
    // Total land area in the selected unit (sq ft when the unit is Manual).
    function AT() {
        return $("areaUnit").value === "manual" ? manualSqft($("area").value) : finite(parseFloat($("area").value));
    }
    function areaSqft() {
        return AT() * units()[AU()];
    }
    function ALAB() {
        return $("areaUnit").value === "manual" ? "K-M-F" : ULAB(AU());
    }
    // Sq ft -> 'kanal-marla-sqft' text.
    function fmtManual(sq) {
        var u = units();
        var k = Math.floor(sq / u.kanal + 1e-9);
        var r = sq - k * u.kanal;
        var m = Math.floor(r / u.marla + 1e-9);
        var f = parseFloat((r - m * u.marla).toFixed(2));
        if (f >= u.marla) {
            m++;
            f = 0;
        }
        if (m >= (num("mpk") || 20)) {
            k++;
            m = 0;
        }
        return k + "-" + m + "-" + f;
    }
    function PA(x) {
        return $("areaUnit").value === "manual" ? manualSqft(x.value) : finite(parseFloat(x.value));
    }
    function setPA(r, v) {
        r.value = $("areaUnit").value === "manual" ? fmtManual(v) : parseFloat(v.toFixed(4));
    }
    function PAsq(x) {
        return Math.round(PA(x) * units()[AU()]);
    }
    function setSq(r, sq) {
        r.value = $("areaUnit").value === "manual" ? fmtManual(sq) : parseFloat((sq / units()[AU()]).toFixed(4));
    }
    function syncAreaInput() {
        var m = $("areaUnit").value === "manual";
        var a = $("area");
        a.type = m ? "text" : "number";
        a.placeholder = m ? "e.g. 2-12-91" : "e.g. 10";
        a.inputMode = m ? "text" : "decimal";
    }
    function areaTip() {
        var t = $("areaTip");
        if (!t)
            return;
        if ($("areaUnit").value !== "manual") {
            t.textContent = "";
            return;
        }
        var q = AT();
        var u = units();
        t.textContent = q > 0 ? "= " + f4(q / u.marla) + " marla" : "Format: kanal-marla-sq ft, e.g. 2-12-91";
    }
    function syncPre() {
        var m = String(parseFloat($("sqm").value));
        var a = String(parseFloat($("apk").value));
        var mv = (m === "272" || m === "225") ? m : "";
        var av = (a === "8" || a === "9.65" || a === "9.8") ? a : "";
        $("sqmPre").value = mv;
        $("caMarla").value = mv;
        $("apkPre").value = av;
        $("caAcre").value = av;
    }
    function unitsChanged() {
        adCalc();
        syncPre();
        areaTip();
        onAreaChange();
        caCalc();
        calc();
    }

    // ======================================================================
    // PARTIES & SHARES
    // ======================================================================
    function parties(n, pre, label) {
        var box = $(pre);
        var oldn = [].map.call(box.querySelectorAll(".pn"), function (x) {
            return x.value;
        });
        var old = [].map.call(box.querySelectorAll("select"), function (s) {
            return s.value;
        });
        var h = "";
        for (var i = 0; i < n; i++) {
            h += '<div class="pb"><div class="party"><input type="text" class="pn" aria-label="' + label + ' ' + (i + 1) + ' name" value="' + esc(oldn[i] || label + ' ' + (i + 1)) + '"><select data-p="1"><option value="f"' + (old[i] === "n" ? '' : ' selected') + '>Filer</option><option value="n"' + (old[i] === "n" ? ' selected' : '') + '>Non-filer</option></select></div><div class="pshare"><input type="number" class="pp" step="1" min="0" max="100" aria-label="' + label + ' ' + (i + 1) + ' share percent" value="' + eq(i, n) + '"><span>%</span><input type="text" inputmode="decimal" class="pa" aria-label="' + label + ' ' + (i + 1) + ' share area"><span class="au"></span></div></div>';
        }
        box.innerHTML = h;
        box.querySelectorAll("select").forEach(function (s) {
            s.addEventListener("change", calc);
        });
        box.querySelectorAll(".pn").forEach(function (x) {
            x.addEventListener("input", calc);
        });
        box.querySelectorAll(".pa").forEach(function (x) {
            x.addEventListener("input", function () {
                fromArea(x);
                calc();
            });
            x.addEventListener("change", function () {
                setSq(x, PAsq(x));
                fromArea(x);
                calc();
            });
        });
        box.querySelectorAll(".pp").forEach(function (x) {
            x.addEventListener("input", function () {
                fromPct(x);
                calc();
            });
            x.addEventListener("change", function () {
                x.value = Math.round(parseFloat(x.value) || 0);
                fromPct(x);
                calc();
            });
        });
        refreshAreas();
    }
    function statuses(id) {
        return [].map.call($(id).querySelectorAll("select"), function (s) {
            return s.value;
        });
    }
    function pname(id, i, label) {
        var x = $(id).querySelectorAll(".pn")[i];
        return (x && x.value.trim()) || label + " " + (i + 1);
    }
    function eq(i, n) {
        var b = Math.floor(100 / n);
        return i < n - 1 ? b : 100 - b * (n - 1);
    }
    function fromPct(x) {
        refreshGroup(x.closest("#sellers") || x.closest("#buyers"));
    }
    function fromArea(x) {
        recalcGroup(x.closest("#sellers") || x.closest("#buyers"));
    }
    function effMode() {
        return mode === "area" && AT() > 0 ? "area" : "pct";
    }
    function applyMode() {
        var a = AT();
        var e = effMode();
        document.querySelectorAll(".pshare").forEach(function (d) {
            var p = d.querySelector(".pp");
            var r = d.querySelector(".pa");
            p.readOnly = e === "area";
            r.readOnly = e === "pct";
            r.disabled = !(a > 0);
            r.placeholder = a > 0 ? ($("areaUnit").value === "manual" ? "e.g. 1-5-20" : "") : "enter area above";
        });
        $("mtip").textContent = (mode === "area" && !(a > 0)) ? "Enter the total land area above to adjust shares by area." : "";
    }
    function refreshAreas() {
        var u = ALAB();
        document.querySelectorAll(".pshare .au").forEach(function (e) {
            e.textContent = u;
        });
        refreshGroup($("sellers"));
        refreshGroup($("buyers"));
        applyMode();
    }
    // Split total sq ft by whole percentages; last person takes the remainder.
    function allocSq(T, ps) {
        var ok = Math.abs(ps.reduce(function (a, b) {
            return a + b;
        }, 0) - 100) <= 0.01;
        var r = ps.map(function (p) {
            return Math.floor(T * p / 100 + 1e-9);
        });
        if (ok && r.length) {
            var l = r.length - 1;
            var o = 0;
            for (var i = 0; i < l; i++)
                o += r[i];
            r[l] = parseFloat((T - o).toFixed(2));
        }
        return r;
    }
    // Percent -> area for every person in a group.
    function refreshGroup(g) {
        var rows = g.querySelectorAll(".pshare");
        if (!(AT() > 0)) {
            rows.forEach(function (d) {
                d.querySelector(".pa").value = "";
            });
            return;
        }
        var sq = allocSq(areaSqft(), [].map.call(rows, function (d) {
            return Math.round(finite(parseFloat(d.querySelector(".pp").value)));
        }));
        rows.forEach(function (d, i) {
            setSq(d.querySelector(".pa"), sq[i]);
        });
    }
    // Area -> whole-number percent for every person in a group (balanced to 100).
    function recalcGroup(g) {
        var rows = g.querySelectorAll(".pshare");
        var T = areaSqft();
        if (!(T > 0))
            return;
        var sq = [].map.call(rows, function (d) {
            return PAsq(d.querySelector(".pa"));
        });
        var sum = sq.reduce(function (a, b) {
            return a + b;
        }, 0);
        var ok = Math.abs(sum - T) <= 0.5;
        var pc = sq.map(function (v) {
            return v / T * 100;
        });
        if (ok && pc.length) {
            var w = pc.map(Math.round);
            w[w.length - 1] += 100 - w.reduce(function (a, b) {
                return a + b;
            }, 0);
            pc = w;
        }
        rows.forEach(function (d, i) {
            d.querySelector(".pp").value = ok ? pc[i] : parseFloat(pc[i].toFixed(2));
        });
    }
    function recalcAll() {
        recalcGroup($("sellers"));
        recalcGroup($("buyers"));
    }
    function areaOff(id) {
        if (effMode() !== "area")
            return false;
        var o = 0;
        $(id).querySelectorAll(".pa").forEach(function (x) {
            o += PAsq(x);
        });
        return Math.abs(o - areaSqft()) > 0.5;
    }
    function onAreaChange() {
        areaTip();
        var any = [].some.call(document.querySelectorAll(".pa"), function (x) {
            return x.value === "";
        });
        if (effMode() === "area" && !any) {
            document.querySelectorAll(".pshare .au").forEach(function (e) {
                e.textContent = ALAB();
            });
            recalcAll();
            applyMode();
        }
        else
            refreshAreas();
    }
    // Whole-number percentage share of each person in a group.
    function shares(id) {
        return [].map.call($(id).querySelectorAll(".pshare"), function (d) {
            var v = finite(parseFloat(d.querySelector(".pp").value));
            return effMode() === "area" ? v : Math.round(v);
        });
    }
    function equalize(id) {
        var xs = $(id).querySelectorAll(".pp");
        xs.forEach(function (x, i) {
            x.value = eq(i, xs.length);
        });
        refreshAreas();
        calc();
    }
    function setN(id, pre, label) {
        var n = Math.floor(+$(id).value);
        if (!(n >= 1))
            return;
        $(id).value = n;
        parties(n, pre, label);
        calc();
    }

    // ======================================================================
    // CALCULATION
    // ======================================================================
    function line(a, b, v) {
        return '<div class="res"><span>' + a + (b ? '<small>' + b + '</small>' : '') + '</span><span>' + fmt(v) + '</span></div>';
    }
    // Main calculation: reads the form, builds the receipt, summary tiles and copy text.
    function calc() {
        var land = Math.max(cl(num("rate") * r4(areaSqft() / units()[$("rateUnit").value])), cl(num("direct")));
        var built = $("cons").value === "yes";
        var cons = built ? Math.max(cl(num("carea") * num("crate")), cl(num("cdirect"))) : 0;
        var unsanc = built && $("map").value === "no";
        var value = land + cons;
        // FBR valuation: used for 236C and 236K only (never for stamp duty, TTIP, PLRA or fees).
        // Per marla = rate x land area (+ construction cost); total = lump sum for the whole property.
        var fbrRate = num("fbr");
        var fbrOn = fbrRate > 0;
        var fbrValue = 0;
        if (fbrOn)
            fbrValue = $("fbrUnit").value === "marla" ? cl(fbrRate * r4(areaSqft() / units().marla)) + cons : cl(fbrRate);
        var taxBase = fbrOn ? ($("fbrHigher").checked ? Math.max(value, fbrValue) : fbrValue) : value;
        var sellers = statuses("sellers");
        var buyers = statuses("buyers");
        var sp = shares("sellers");
        var bp = shares("buyers");
        var h = line("Land value", "higher of DC value and entered amount", land);
        if (built)
            h += line("Construction cost (ملبہ)", "", cons);
        h += line("Total property value", "", value);
        if (fbrOn) {
            h += line("FBR value", "used for 236C and 236K only", fbrValue);
            if (taxBase !== value)
                h += line("236C / 236K tax base", $("fbrHigher").checked ? "higher of FBR and property value" : "FBR value", taxBase);
        }
        h += '<div class="sub2">Charges</div>';
        var sd = cl(value * num("sd") / 100);
        var tt = cl(value * num("tt") / 100);
        var plra = value <= 0 ? 0 : (value <= num("pl") ? cl(num("plf")) : cl(value * num("plp") / 100));
        var fee = value <= 0 ? 0 : cl(value > num("fl") ? num("fh") : num("fo"));
        var um = unsanc ? cl(value * num("um") / 100) : 0;
        h += line("Stamp duty", num("sd") + "%", sd);
        h += line("TTIP", num("tt") + "%", tt);
        h += line("PLRA fee", value <= num("pl") ? "fixed" : num("plp") + "% of value", plra);
        h += line("Additional fee", "", fee);
        if (unsanc)
            h += line("Unsanctioned map charge", num("um") + "%", um);
        var gen = sd + tt + plra + fee + um;
        h += '<div class="cat"><span>Total charges</span><span>' + fmt(gen) + "</span></div>";
        var sT = 0;
        var bT = 0;
        var sTi = [];
        var bTi = [];
        h += '<div class="sub2">Sellers: 236C</div>';
        sellers.forEach(function (s, i) {
            var r = s === "f" ? num("c1") : num("c2");
            var t = cl(taxBase * sp[i] / 100 * r / 100);
            sT += t;
            sTi.push(t);
            h += line(esc(pname("sellers", i, "Seller")) + (s === "f" ? " (filer)" : " (non-filer)"), r + "% on " + fmt(cl(taxBase * sp[i] / 100)) + " share (" + parseFloat(sp[i].toFixed(2)) + "%)", t);
        });
        h += '<div class="cat"><span>Total seller tax</span><span>' + fmt(sT) + '</span></div><div class="sub2">Purchasers: 236K</div>';
        buyers.forEach(function (s, i) {
            var r = s === "f" ? num("k1") : num("k2");
            var t = cl(taxBase * bp[i] / 100 * r / 100);
            bT += t;
            bTi.push(t);
            h += line(esc(pname("buyers", i, "Purchaser")) + (s === "f" ? " (filer)" : " (non-filer)"), r + "% on " + fmt(cl(taxBase * bp[i] / 100)) + " share (" + parseFloat(bp[i].toFixed(2)) + "%)", t);
        });
        h += '<div class="cat"><span>Total purchaser tax</span><span>' + fmt(bT) + '</span></div>';
        var xT = 0;
        var xs = 0;
        var xp = 0;
        var xl = [];
        var xh = "";
        document.querySelectorAll("#xlist .xrow").forEach(function (r, ri) {
            var nm = r.children[0].value.trim();
            var a = cl(pn(r.children[1].value));
            var sd2 = r.dataset.side === "s" ? "s" : "p";
            if (!nm && !a)
                return;
            xT += a;
            if (sd2 === "s")
                xs += a;
            else
                xp += a;
            xl.push({ ri: ri, n: nm || "Expense", a: a, s: sd2 });
            xh += line(esc(nm || "Expense"), "Paid by " + (sd2 === "s" ? "seller" : "purchaser"), a);
        });
        if (xh)
            h += '<div class="sub2">Additional expenses</div>' + xh + '<div class="cat"><span>Total additional expenses</span><span>' + fmt(xT) + "</span></div>";
        var items = [["stamp", "Stamp duty", sd], ["ttip", "TTIP", tt], ["plra", "PLRA fee", plra], ["fee", "Additional fee", fee]];
        if (unsanc)
            items.push(["map", "Unsanctioned map charge", um]);
        items.push(["c236", "236C (sellers)", sT], ["k236", "236K (purchasers)", bT]);
        var sP = xs;
        var pP = xp;
        var cs = xs;
        var cp = xp;
        var wh = "";
        items.forEach(function (it) {
            var isS = payer[it[0]] === "s";
            if (isS)
                sP += it[2];
            else
                pP += it[2];
            if (it[0] !== "c236" && it[0] !== "k236") {
                if (isS)
                    cs += it[2];
                else
                    cp += it[2];
            }
            wh += payRow(it[1], it[2], isS, it[0]);
        });
        var sCh = alloc(cs, sp);
        var sK = alloc(payer.k236 === "s" ? bT : 0, sp);
        var pCh = alloc(cp, bp);
        var pC = alloc(payer.c236 === "p" ? sT : 0, bp);
        var sC = sp.map(function (p, i) {
            return payer.c236 === "s" ? sTi[i] : 0;
        });
        var pK = bp.map(function (p, i) {
            return payer.k236 === "p" ? bTi[i] : 0;
        });
        var sAmt = sp.map(function (p, i) {
            return sCh[i] + sC[i] + sK[i];
        });
        var pAmt = bp.map(function (p, i) {
            return pCh[i] + pK[i] + pC[i];
        });
        h += '<details class="who"' + (whoOpen ? " open" : "") + '><summary class="whosum"><span>Who pays what</span><span class="whotot">Seller ' + fmt(sP) + ' \u00b7 Purchaser ' + fmt(pP) + '</span></summary>' + wh + '<div class="cat"><span>Seller pays</span><span>' + fmt(sP) + '</span></div>';
        sAmt.forEach(function (v, i) {
            h += line(esc(pname("sellers", i, "Seller")), "", v);
        });
        h += '<div class="cat"><span>Purchaser pays</span><span>' + fmt(pP) + '</span></div>';
        pAmt.forEach(function (v, i) {
            h += line(esc(pname("buyers", i, "Purchaser")), "", v);
        });
        h += '</details>';
        var sSum = sp.reduce(function (a, b) {
            return a + b;
        }, 0);
        var bSum = bp.reduce(function (a, b) {
            return a + b;
        }, 0);
        var sBad = Math.abs(sSum - 100) > 0.01 || areaOff("sellers");
        var bBad = Math.abs(bSum - 100) > 0.01 || areaOff("buyers");
        var r2 = function (v) {
            return parseFloat(v.toFixed(2));
        };
        $("serr").textContent = sBad ? (Math.abs(sSum - 100) > 0.01 ? "Seller shares total " + r2(sSum) + "%. They must add up to 100%." : "Seller areas must add up to the total area.") : "";
        $("berr").textContent = bBad ? (Math.abs(bSum - 100) > 0.01 ? "Purchaser shares total " + r2(bSum) + "%. They must add up to 100%." : "Purchaser areas must add up to the total area.") : "";
        if (sBad || bBad)
            h = '<div class="errb">Fix the shares before relying on these figures: ' + (sBad ? 'seller shares total ' + r2(sSum) + '%' : '') + (sBad && bBad ? '; ' : '') + (bBad ? 'purchaser shares total ' + r2(bSum) + '%' : '') + ' (must be 100%).</div>' + h;
        $("out").innerHTML = h;
        $("total").textContent = fmt(gen + sT + bT + xT);
        var G = gen + sT + bT + xT;
        lastTotal = G;
        $("fbrTip").textContent = fbrOn ? "FBR value " + fmt(fbrValue) + " \u00b7 236C/236K charged on " + fmt(taxBase) : "";
        var T = function (i, v) {
            var e = $(i);
            if (e)
                e.textContent = fmt(v);
        };
        T("sumTotal", G);
        T("mtotal", G);
        T("sumValue", value);
        T("sumCharges", gen);
        T("sumSeller", sT);
        T("sumBuyer", bT);
        T("sumExp", xT);
        T("sumSellerPay", sP);
        T("sumBuyerPay", pP);
        var cn = $("caseName").value.trim();
        var dd = details();
        var rh = "";
        var buildSummary = function (iw) {
        var tg = function (x) {
            return iw ? " (" + (x === "s" ? "seller" : "purchaser") + ")" : "";
        };
        var L = ["PROPERTY REGISTRY ESTIMATE", "Date: " + new Date().toLocaleDateString("en-GB")];
        dd.forEach(function (q) {
            L.push(q[0] ? q[0] + ": " + q[1] : q[1]);
        });
        L.push("", "Land value: " + fmt(land));
        if (built)
            L.push("Construction cost: " + fmt(cons));
        L.push("Total property value: " + fmt(value));
        if (fbrOn)
            L.push("FBR value: " + fmt(fbrValue) + (taxBase !== value ? " (236C/236K charged on " + fmt(taxBase) + ")" : ""));
        L.push("", "Charges and taxes");
        items.forEach(function (it) {
            L.push("- " + it[1] + ": " + fmt(it[2]) + tg(payer[it[0]]));
        });
        xl.forEach(function (e) {
            L.push("- " + e.n + ": " + fmt(e.a) + tg(e.s));
        });
        if (iw) {
            var ps = function (x) {
                return x === "f" ? "Filer" : "Non-filer";
            };
            L.push("", "Seller pays: " + fmt(sP));
            sAmt.forEach(function (v, i) {
                var a1 = sCh[i];
                var c1 = sC[i];
                var k1 = sK[i];
                L.push("  " + pname("sellers", i, "Seller") + " (" + ps(sellers[i]) + "): " + fmt(v));
                L.push("     Charges and expenses: " + fmt(a1));
                L.push("     236C: " + fmt(c1));
                if (k1 > 0)
                    L.push("     236K: " + fmt(k1));
            });
            L.push("", "Purchaser pays: " + fmt(pP));
            pAmt.forEach(function (v, i) {
                var a1 = pCh[i];
                var k1 = pK[i];
                var c1 = pC[i];
                L.push("  " + pname("buyers", i, "Purchaser") + " (" + ps(buyers[i]) + "): " + fmt(v));
                L.push("     Charges and expenses: " + fmt(a1));
                L.push("     236K: " + fmt(k1));
                if (c1 > 0)
                    L.push("     236C: " + fmt(c1));
            });
        }
        L.push("", "GRAND TOTAL: " + fmt(sP + pP));
        if (sBad || bBad)
            L.push("(Party shares do not total 100%, so figures may be off)");
        return L.join("\n");
        };
        summaryFn = buildSummary;
        summaryText = buildSummary($("incWhoCopy").checked);
        dd.forEach(function (q) {
            rh += '<div>' + (q[0] ? '<b>' + esc(q[0]) + ':</b> ' : '') + esc(q[1]) + '</div>';
        });
        $("rdetails").innerHTML = rh;
        autosave();
        var st = $("status");
        if (st) {
            st.textContent = (sBad || bBad) ? "Check shares" : "Shares balanced";
            st.className = "badge " + ((sBad || bBad) ? "bad" : "ok");
        }
    }
    // One 'Who pays what' row with its flip button.
    function payRow(label, amt, isS, k) {
        return '<div class="res"><span>' + esc(label) + '<small class="onlyprint">Paid by ' + (isS ? "seller" : "purchaser") + '</small></span><span>' + fmt(amt) + ' <button type="button" class="flip noprint" data-k="' + k + '" title="Switch who pays">' + (isS ? "Seller" : "Purchaser") + ' \u21c4</button></span></div>';
    }

    // ======================================================================
    // EXPENSES & RECEIPT DETAILS
    // ======================================================================
    function addExp(e) {
        var d = document.createElement("div");
        d.className = "xrow";
        d.dataset.side = (e && e.s === "s") ? "s" : "p";
        d.innerHTML = '<input type="text" placeholder="Expense name"><input type="text" inputmode="decimal" data-money placeholder="Amount"><button type="button" class="btn xflip" title="Switch who pays this expense"></button><button type="button" class="xdel" aria-label="Remove expense" title="Remove this expense">Remove</button>';
        var nm = d.children[0];
        var am = d.children[1];
        var fl = d.children[2];
        var rm = d.children[3];
        if (e) {
            nm.value = e.n || "";
            am.value = e.a || "";
            fmtMoneyEl(am);
        }
        var lab = function () {
            fl.textContent = d.dataset.side === "s" ? "Seller \u21c4" : "Purchaser \u21c4";
        };
        lab();
        nm.addEventListener("input", calc);
        am.addEventListener("input", calc);
        fl.addEventListener("click", function () {
            d.dataset.side = d.dataset.side === "s" ? "p" : "s";
            lab();
            calc();
        });
        rm.addEventListener("click", function () {
            d.remove();
            calc();
        });
        $("xlist").appendChild(d);
        if (!e)
            nm.focus();
    }
    function addDetail(e) {
        var d = document.createElement("div");
        d.className = "drow";
        d.innerHTML = '<input type="text" list="dlabels" placeholder="Label, e.g. Plot no."><input type="text" placeholder="Value"><button type="button" class="xdel" aria-label="Remove detail" title="Remove this detail">Remove</button>';
        var a = d.children[0];
        var b = d.children[1];
        var r = d.children[2];
        if (e) {
            a.value = e.l || "";
            b.value = e.v || "";
        }
        a.addEventListener("input", calc);
        b.addEventListener("input", calc);
        r.addEventListener("click", function () {
            d.remove();
            calc();
        });
        $("dlist").appendChild(d);
        if (!e)
            a.focus();
    }
    function details() {
        var o = [];
        document.querySelectorAll("#dlist .drow").forEach(function (r) {
            var l = r.children[0].value.trim();
            var v = r.children[1].value.trim();
            if (l || v)
                o.push([l, v]);
        });
        return o;
    }

    // ======================================================================
    // PRINT & COPY SUMMARY
    // ======================================================================
    // Prepare the receipt for printing: scale to one A4 page, honour the 'Who pays what' option.
    function prepPrint() {
        var r = $("receipt");
        var inc = $("incWhoPrint").checked;
        syncNoWho();
        if (!prepping) {
            prepping = true;
            wd = $("out").querySelector("details.who");
            wasO = wd ? wd.open : true;
            if (wd && inc)
                wd.open = true;
        }
        var c = r.cloneNode(true);
        if (!inc) {
            var w0 = c.querySelector("details.who");
            if (w0)
                w0.remove();
        }
        c.removeAttribute("id");
        c.style.cssText = "position:absolute;left:-9999px;top:0;width:700px;border:0;padding:0;margin:0;zoom:1;visibility:hidden";
        c.querySelector(".rhead").style.display = "block";
        c.querySelector("h2").style.display = "none";
        c.querySelectorAll(".noprint").forEach(function (x) {
            x.remove();
        });
        document.body.appendChild(c);
        var h = c.scrollHeight;
        document.body.removeChild(c);
        r.style.setProperty("--ps", Math.min(1, 980 / Math.max(h, 1)));
        $("rdate").textContent = new Date().toLocaleDateString("en-GB");
    }
    function fbCopy(t, done) {
        var ta = document.createElement("textarea");
        ta.value = t;
        ta.style.cssText = "position:fixed;opacity:0";
        document.body.appendChild(ta);
        ta.select();
        try {
            document.execCommand("copy");
            done();
        }
        catch (e) {
        }
        document.body.removeChild(ta);
    }
    function syncNoWho() {
        $("receipt").classList.toggle("nowho", !$("incWhoPrint").checked);
    }

    // ======================================================================
    // STATE, AUTOSAVE & SAVED CASES
    // ======================================================================
    // Clear everything and return to one seller and one purchaser.
    function resetAll() {
        ["rate", "area", "direct", "fbr", "carea", "crate", "cdirect"].forEach(function (i) {
            $(i).value = "";
        });
        $("rateUnit").value = "marla";
        $("fbrUnit").value = "marla";
        $("fbrHigher").checked = true;
        $("areaUnit").value = "marla";
        syncAreaInput();
        $("cons").value = "no";
        $("map").value = "yes";
        $("consBox").classList.add("hide");
        $("ns").value = 1;
        $("nb").value = 1;
        $("sellers").innerHTML = "";
        $("buyers").innerHTML = "";
        $("xlist").innerHTML = "";
        payer = Object.assign({}, DEF);
        $("caseName").value = "";
        $("dlist").innerHTML = "";
        $("incWhoPrint").checked = true;
        $("incWhoCopy").checked = true;
        syncNoWho();
        mode = "pct";
        document.querySelectorAll("#smode button").forEach(function (x) {
            x.classList.toggle("on", x.getAttribute("data-m") === "pct");
        });
        parties(1, "sellers", "Seller");
        parties(1, "buyers", "Purchaser");
        calc();
    }
    // Collect every input into one object (used by autosave and saved cases).
    function getState() {
        var st = { f: {}, d: [], inc: { p: $("incWhoPrint").checked, c: $("incWhoCopy").checked }, mode: mode, fbrHigher: $("fbrHigher").checked, payer: payer, cname: $("caseName").value, sellers: [], buyers: [], x: [] };
        IDS.forEach(function (i) {
            st.f[i] = $(i).value;
        });
        ["sellers", "buyers"].forEach(function (id) {
            st[id] = [].map.call($(id).querySelectorAll(".pb"), function (d) {
                return { n: d.querySelector(".pn").value, s: d.querySelector("select").value, p: d.querySelector(".pp").value, a: d.querySelector(".pa").value };
            });
        });
        document.querySelectorAll("#xlist .xrow").forEach(function (r) {
            st.x.push({ n: r.children[0].value, a: r.children[1].value, s: r.dataset.side });
        });
        document.querySelectorAll("#dlist .drow").forEach(function (r) {
            st.d.push({ l: r.children[0].value, v: r.children[1].value });
        });
        return st;
    }
    function setN2(id, box, label, arr) {
        var n = Math.max(1, arr.length);
        $(id).value = n;
        $(box).innerHTML = "";
        parties(n, box, label);
        [].forEach.call($(box).querySelectorAll(".pb"), function (d, i) {
            var a = arr[i];
            if (!a)
                return;
            d.querySelector(".pn").value = a.n;
            d.querySelector("select").value = a.s;
            d.querySelector(".pp").value = a.p;
        });
    }
    // Restore the form from a saved state object.
    function setState(st) {
        if (!st)
            return;
        if (st.f && st.f.areaUnit) {
            $("areaUnit").value = st.f.areaUnit;
            syncAreaInput();
        }
        IDS.forEach(function (i) {
            if (st.f && st.f[i] !== undefined)
                $(i).value = st.f[i];
        });
        $("consBox").classList.toggle("hide", $("cons").value !== "yes");
        mode = st.mode === "area" ? "area" : "pct";
        document.querySelectorAll("#smode button").forEach(function (x) {
            x.classList.toggle("on", x.getAttribute("data-m") === mode);
        });
        payer = Object.assign({}, DEF, st.payer || {});
        $("caseName").value = st.cname || "";
        $("fbrHigher").checked = st.fbrHigher !== false;
        setN2("ns", "sellers", "Seller", st.sellers || []);
        setN2("nb", "buyers", "Purchaser", st.buyers || []);
        refreshAreas();
        if (mode === "area" && AT() > 0) {
            ["sellers", "buyers"].forEach(function (id) {
                var arr = st[id] || [];
                [].forEach.call($(id).querySelectorAll(".pb"), function (d, i) {
                    if (arr[i] && arr[i].a !== "")
                        d.querySelector(".pa").value = arr[i].a;
                });
            });
        }
        if (effMode() === "area")
            recalcAll();
        applyMode();
        $("xlist").innerHTML = "";
        (st.x || []).forEach(function (e) {
            addExp(e);
        });
        $("dlist").innerHTML = "";
        (st.d || []).forEach(function (e) {
            addDetail(e);
        });
        if (st.inc) {
            $("incWhoPrint").checked = st.inc.p !== false;
            $("incWhoCopy").checked = st.inc.c !== false;
        }
        syncNoWho();
        syncPre();
        syncAreaInput();
        fmtAllMoney();
        areaTip();
        calc();
    }
    function readJ(k) {
        try {
            return JSON.parse(localStorage.getItem(k));
        }
        catch (e) {
            return null;
        }
    }
    // Debounced save of the current form to localStorage.
    function autosave() {
        if (savePaused)
            return;
        clearTimeout(saveT);
        saveT = setTimeout(function () {
            var a = $("autosave");
            try {
                localStorage.setItem("dcrc:auto", JSON.stringify(getState()));
                if (a)
                    a.textContent = "Autosaved " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            }
            catch (e) {
                if (a)
                    a.textContent = "Autosave unavailable";
            }
        }, 300);
    }
    // Saved cases are stored as { name: state + { saved: timestamp, total: grand total } }.
    function cases() {
        return readJ("dcrc:cases") || {};
    }
    function storeCases(c) {
        try {
            var prev = cases();
            localStorage.setItem("dcrc:cases", JSON.stringify(c));
            // Mirror the change to the SavedCases folder (no-op until a folder is linked).
            Object.keys(c).forEach(function (k) {
                if (JSON.stringify(c[k]) !== JSON.stringify(prev[k]))
                    fsWrite(k, c[k]);
            });
            Object.keys(prev).forEach(function (k) {
                if (!c[k])
                    fsRemove(k);
            });
            return true;
        }
        catch (e) {
            return false;
        }
    }
    function caseLabel(k, c) {
        var d = c.saved ? new Date(c.saved).toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "--/--/--";
        return k + " | " + (c.area || "-") + " | " + (typeof c.total === "number" ? fmt(c.total) : "-") + " | " + d;
    }
    function uniqueName(base, all) {
        var n = base;
        var i = 2;
        while (all[n])
            n = base + " " + i++;
        return n;
    }
    // Rebuild the saved-cases list (newest first), filtered by the search box.
    function listCases(sel) {
        var all = cases();
        var q = $("caseSearch").value.trim().toLowerCase();
        var keys = Object.keys(all).filter(function (k) {
            return !q || k.toLowerCase().indexOf(q) >= 0;
        }).sort(function (a, b) {
            return (all[b].saved || 0) - (all[a].saved || 0) || a.localeCompare(b);
        });
        var h = "";
        keys.forEach(function (k) {
            h += '<option value="' + esc(k) + '">' + esc(caseLabel(k, all[k])) + "</option>";
        });
        $("caseList").innerHTML = h;
        if (sel && keys.indexOf(sel) >= 0)
            $("caseList").value = sel;
        var n = Object.keys(all).length;
        $("caseCount").textContent = n ? (q ? keys.length + " of " + n + " cases" : n + (n === 1 ? " case" : " cases")) : "No saved cases yet.";
    }
    // Case actions return the message to show the user.
    function caseSaveAs(name) {
        name = String(name || "").trim();
        if (!name)
            return "Enter a case name first.";
        var c = cases();
        var st = getState();
        st.cname = name;
        st.saved = Date.now();
        st.total = lastTotal;
        st.area = fmtManual(areaSqft());
        c[name] = st;
        if (!storeCases(c))
            return "Could not save: storage is unavailable.";
        listCases(name);
        return "Saved \u201c" + name + "\u201d.";
    }
    function caseDuplicate(k) {
        var c = cases();
        if (!k || !c[k])
            return "Select a saved case to duplicate.";
        var nm = uniqueName(k + " (copy)", c);
        c[nm] = JSON.parse(JSON.stringify(c[k]));
        c[nm].cname = nm;
        c[nm].saved = Date.now();
        storeCases(c);
        listCases(nm);
        return "Duplicated as \u201c" + nm + "\u201d.";
    }
    function caseRename(k, nn) {
        var c = cases();
        nn = String(nn || "").trim();
        if (!k || !c[k])
            return "Select a saved case to rename.";
        if (!nn || nn === k)
            return "";
        if (c[nn])
            return "A case with that name already exists.";
        c[nn] = c[k];
        c[nn].cname = nn;
        delete c[k];
        storeCases(c);
        if ($("caseName").value.trim() === k)
            $("caseName").value = nn;
        listCases(nn);
        return "Renamed to \u201c" + nn + "\u201d.";
    }
    function caseDelete(k) {
        var c = cases();
        if (!k || !c[k])
            return "Select a saved case to delete.";
        delete c[k];
        storeCases(c);
        listCases();
        return "Deleted.";
    }
    function cmsg(t) {
        $("caseMsg").textContent = t;
    }

    // ======================================================================
    // SAVEDCASES FOLDER (File System Access API: Chrome / Edge)
    // ======================================================================
    // A web page cannot write to disk on its own, so the user picks the program folder once.
    // A "SavedCases" folder is created inside it and every case is kept there as a .json file.
    // The folder handle is remembered in IndexedDB; browsers may ask to re-allow access per visit.
    var fsDir = null; // linked SavedCases directory handle
    var fsStored = null; // remembered handle that still needs permission
    var fsChain = Promise.resolve();
    var FS_OK = typeof window.showDirectoryPicker === "function";
    function idb(mode, fn) {
        return new Promise(function (res, rej) {
            var r = indexedDB.open("dcrc-fs", 1);
            r.onupgradeneeded = function () {
                r.result.createObjectStore("h");
            };
            r.onerror = function () {
                rej(r.error);
            };
            r.onsuccess = function () {
                var tx = r.result.transaction("h", mode);
                var req = fn(tx.objectStore("h"));
                tx.oncomplete = function () {
                    res(req && req.result);
                };
                tx.onerror = function () {
                    rej(tx.error);
                };
            };
        });
    }
    function dmsg(t) {
        $("diskMsg").textContent = t;
    }
    function diskUI() {
        $("caseFolder").hidden = !FS_OK || NATIVE;
        $("caseFolder").textContent = fsDir ? "Change folder" : "Choose program folder";
        $("caseSync").hidden = !fsDir;
        $("caseReconnect").hidden = !(FS_OK && fsStored && !fsDir);
    }
    function fsFile(name) {
        var f = String(name).replace(/[\\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/[. ]+$/, "").slice(0, 120);
        return (f || "case") + ".json";
    }
    function fsQueue(task) {
        fsChain = fsChain.then(task).catch(function (e) {
            dmsg("Could not write to the SavedCases folder: " + (e && e.message ? e.message : e));
        });
    }
    function fsWrite(name, obj) {
        var dir = fsDir;
        if (!dir)
            return;
        fsQueue(async function () {
            var fh = await dir.getFileHandle(fsFile(name), { create: true });
            var w = await fh.createWritable();
            await w.write(JSON.stringify(obj, null, 2));
            await w.close();
        });
    }
    function fsRemove(name) {
        var dir = fsDir;
        if (!dir)
            return;
        fsQueue(async function () {
            try {
                await dir.removeEntry(fsFile(name));
            }
            catch (e) {
                if (!e || e.name !== "NotFoundError")
                    throw e;
            }
        });
    }
    // Merge the folder's cases into this browser (newest wins) and push local-only cases to the folder.
    async function fsSync() {
        var dir = fsDir;
        var local = cases();
        var onDisk = {};
        var added = 0;
        for await (var e of dir.values()) {
            if (e.kind !== "file" || !/\.json$/i.test(e.name))
                continue;
            try {
                var obj = JSON.parse(await (await e.getFile()).text());
                if (!obj || typeof obj !== "object")
                    continue;
                var key = String(obj.cname || e.name.replace(/\.json$/i, ""));
                onDisk[key] = obj.saved || 0;
                if (!local[key] || (obj.saved || 0) > (local[key].saved || 0)) {
                    local[key] = obj;
                    added++;
                }
            }
            catch (x) { /* skip unreadable files */ }
        }
        try {
            localStorage.setItem("dcrc:cases", JSON.stringify(local));
        }
        catch (x) { /* storage full */ }
        Object.keys(local).forEach(function (k) {
            if (!(k in onDisk) || (local[k].saved || 0) > onDisk[k])
                fsWrite(k, local[k]);
        });
        await fsChain;
        listCases($("caseList").value);
        return added;
    }
    async function fsLink(dir) {
        fsDir = dir;
        fsStored = null;
        diskUI();
        var n = await fsSync();
        dmsg("Saving to the SavedCases folder" + (n ? " (" + n + " case" + (n === 1 ? "" : "s") + " loaded from it)." : "."));
    }
    async function fsPick() {
        try {
            var root = await window.showDirectoryPicker({ id: "dcrc", mode: "readwrite" });
            var dir = root.name === "SavedCases" ? root : await root.getDirectoryHandle("SavedCases", { create: true });
            await idb("readwrite", function (st) {
                return st.put(dir, "dir");
            });
            await fsLink(dir);
        }
        catch (e) {
            if (e && e.name !== "AbortError")
                dmsg("Could not use that folder: " + (e.message || e.name) + " Try your program folder (the one holding the HTML file).");
        }
    }
    async function fsReconnect() {
        try {
            if ((await fsStored.requestPermission({ mode: "readwrite" })) === "granted")
                await fsLink(fsStored);
            else
                dmsg("Permission was not granted, so cases stay in this browser only.");
        }
        catch (e) {
            dmsg("Could not reconnect: " + (e.message || e.name));
        }
    }
    // Android app: the same folder interface, backed by Capacitor's Filesystem plugin.
    function nativeDirHandle(FS, where) {
        var P = "SavedCases/";
        return {
            kind: "directory",
            name: "SavedCases",
            where: where,
            getFileHandle: async function (n) {
                return {
                    kind: "file",
                    name: n,
                    createWritable: async function () {
                        var buf = "";
                        return {
                            write: async function (t) {
                                buf += t;
                            },
                            close: async function () {
                                await FS.writeFile({ path: P + n, data: buf, directory: where, encoding: "utf8", recursive: true });
                            }
                        };
                    },
                    getFile: async function () {
                        var r = await FS.readFile({ path: P + n, directory: where, encoding: "utf8" });
                        return { text: async function () {
                            return r.data;
                        } };
                    }
                };
            },
            removeEntry: async function (n) {
                try {
                    await FS.deleteFile({ path: P + n, directory: where });
                }
                catch (e) {
                    throw { name: "NotFoundError", message: "not found" };
                }
            },
            values: async function* () {
                var r;
                try {
                    r = await FS.readdir({ path: "SavedCases", directory: where });
                }
                catch (e) {
                    return;
                }
                for (var f of r.files || [])
                    yield await this.getFileHandle(f.name || f);
            }
        };
    }
    var WHERE_TEXT = { DOCUMENTS: "Documents/SavedCases", EXTERNAL: "Android/data/<app>/files/SavedCases", DATA: "the app's private storage (SavedCases)" };
    async function nativeLink() {
        var FS = window.Capacitor.Plugins.Filesystem;
        if (!FS) {
            dmsg("File storage plugin missing, so cases stay inside the app only.");
            return;
        }
        try {
            await FS.requestPermissions();
        }
        catch (e) { /* not needed on newer Android */ }
        var where = ["DOCUMENTS", "EXTERNAL", "DATA"];
        for (var i = 0; i < where.length; i++) {
            try {
                await FS.writeFile({ path: "SavedCases/.probe", data: "ok", directory: where[i], encoding: "utf8", recursive: true });
                await fsLink(nativeDirHandle(FS, where[i]));
                dmsg("Saved cases are also stored as files in " + WHERE_TEXT[where[i]] + " on this phone.");
                return;
            }
            catch (e) { /* try the next location */ }
        }
        dmsg("Could not create the SavedCases folder, so cases stay inside the app only.");
    }
    function loadScript(src) {
        return new Promise(function (res, rej) {
            if (window.PDFLib)
                return res();
            var t = document.createElement("script");
            t.src = src;
            t.onload = res;
            t.onerror = function () {
                rej(new Error("Could not load " + src));
            };
            document.head.appendChild(t);
        });
    }
    // Build a one-page A4 receipt PDF from the summary text and open the phone's share sheet.
    async function sharePdf() {
        await loadScript("lib/pdf-lib.min.js");
        var P = window.Capacitor.Plugins;
        var lines = (summaryFn ? summaryFn($("incWhoPrint").checked) : summaryText).split("\n").map(function (x) {
            return x.replace(/[^\x20-\x7E\u00A0-\u00FF]/g, "?");
        });
        lines.push("", "Estimate only. - Error Margin +-1,000/Rs");
        var doc = await window.PDFLib.PDFDocument.create();
        var reg = await doc.embedFont(window.PDFLib.StandardFonts.Helvetica);
        var bold = await doc.embedFont(window.PDFLib.StandardFonts.HelveticaBold);
        var W = 595.28;
        var H = 841.89;
        var M = 42;
        var fs = 11.5;
        while (fs > 7 && lines.length * fs * 1.5 > H - 2 * M)
            fs -= 0.5;
        var lh = fs * 1.5;
        var perPage = Math.max(1, Math.floor((H - 2 * M) / lh));
        var page = null;
        var stripe = false;
        lines.forEach(function (ln, i) {
            if (i % perPage === 0) {
                page = doc.addPage([W, H]);
                stripe = false;
            }
            var y = H - M - (i % perPage) * lh - fs;
            if (!ln.trim()) {
                stripe = false;
                return;
            }
            var head = i === 0 || /^(Charges and taxes|Seller pays|Purchaser pays|GRAND TOTAL)/.test(ln);
            var f = head ? bold : reg;
            var at = ln.lastIndexOf(": ");
            var left = at > 0 ? ln.slice(0, at) : ln;
            var right = at > 0 ? ln.slice(at + 2) : "";
            if (stripe)
                page.drawRectangle({ x: M - 6, y: y - fs * 0.35, width: W - 2 * M + 12, height: lh, color: window.PDFLib.rgb(0.93, 0.95, 0.97) });
            stripe = !stripe;
            page.drawText(left, { x: M, y: y, size: i === 0 ? fs + 3 : fs, font: f });
            if (right)
                page.drawText(right, { x: W - M - f.widthOfTextAtSize(right, fs), y: y, size: fs, font: f });
        });
        var b64 = await doc.saveAsBase64();
        var w = await P.Filesystem.writeFile({ path: "Registry Estimate.pdf", data: b64, directory: "CACHE" });
        await P.Share.share({ title: "Registry estimate", url: w.uri, dialogTitle: "Share or print receipt" });
    }
    async function fsRestore() {
        if (NATIVE) {
            await nativeLink();
            diskUI();
            return;
        }
        if (!FS_OK) {
            dmsg("Saving to a folder needs Chrome or Edge. Cases stay in this browser.");
            diskUI();
            return;
        }
        try {
            var h = await idb("readonly", function (st) {
                return st.get("dir");
            });
            if (!h) {
                diskUI();
                return;
            }
            if ((await h.queryPermission({ mode: "readwrite" })) === "granted")
                await fsLink(h);
            else {
                fsStored = h;
                diskUI();
                dmsg("SavedCases folder is remembered. Click \u201cReconnect folder\u201d to allow access this visit.");
            }
        }
        catch (e) {
            diskUI();
        }
    }

    // ======================================================================
    // AREA CALCULATOR PANEL
    // ======================================================================
    // Area calculator: convert units and show totals.
    function caCalc() {
        var u = units();
        caT = num("ca_acre") * u.acre + num("ca_kanal") * u.kanal + num("ca_marla") * u.marla + ($("caSarC").checked ? sSq(num("ca_sar"), u.marla) : 0) + num("ca_sqft");
        var f = function (v) {
            return parseFloat(v.toFixed(4)).toLocaleString("en-PK", { maximumFractionDigits: 4 });
        };
        $("ca_oAcre").textContent = f(caT / u.acre);
        $("ca_oKanal").textContent = f(caT / u.kanal);
        $("ca_oMarla").textContent = f(caT / u.marla);
        $("ca_oSqft").textContent = fN(caT);
        var sc = $("caSarC").checked;
        $("ca_rowS").hidden = !sc;
        $("ca_rowB").hidden = !sc;
        $("ca_sarWrap").hidden = !sc;
        $("ca_oSar").textContent = f(sarTotal(caT, u.marla));
        $("ca_oKmsf").textContent = fmtKMSF(caT);
        $("ca_oKmf").textContent = fmtManual(caT);
        saveCalc();
    }
    function nv(el) {
        var v = parseFloat(el.value);
        return v > 0 ? v : 0;
    }
    // Area calculator: add several people's areas.
    function adCalc() {
        var u = units();
        var T = 0;
        var sar = $("caAdd").classList.contains("sar-on");
        document.querySelectorAll("#adList .adrow").forEach(function (r) {
            T += nv(r.querySelector(".adk")) * u.kanal + nv(r.querySelector(".adm")) * u.marla + (sar ? sSq(nv(r.querySelector(".ads")), u.marla) : 0) + nv(r.querySelector(".adf"));
        });
        $("adTotal").textContent = fmtManual(T);
        $("adSub").textContent = T > 0 ? "= " + f4(T / u.marla) + " marla" : "";
        saveCalc();
        return T;
    }
    function adRow(nm) {
        var d = document.createElement("div");
        d.className = "adrow";
        d.innerHTML = '<input type="text" class="adn" aria-label="Person name"><input type="number" min="0" inputmode="decimal" class="adk" placeholder="0" aria-label="Kanal"><input type="number" min="0" inputmode="decimal" class="adm" placeholder="0" aria-label="Marla"><input type="number" min="0" inputmode="decimal" class="ads" placeholder="0" aria-label="Sarsahi"><input type="number" min="0" inputmode="decimal" class="adf" placeholder="0" aria-label="Square feet">';
        d.querySelector(".adn").value = nm || "Person " + (document.querySelectorAll("#adList .adrow").length + 1);
        d.querySelectorAll("input").forEach(function (x) {
            x.addEventListener("input", adCalc);
        });
        $("adList").appendChild(d);
        adCalc();
        return d;
    }
    function adSet(n) {
        var l = $("adList");
        while (l.children.length < n)
            adRow();
        while (l.children.length > n)
            l.removeChild(l.lastChild);
        adCalc();
    }
    // ---- The calculator panel is remembered between visits until you clear it. ----
    var CA_IDS = ["ca_acre", "ca_kanal", "ca_marla", "ca_sar", "ca_sqft"];
    function getCalcState() {
        var st = { f: {}, sarC: $("caSarC").checked, sarA: $("caSarA").checked, mode: caMode, rows: [] };
        CA_IDS.forEach(function (i) {
            st.f[i] = $(i).value;
        });
        document.querySelectorAll("#adList .adrow").forEach(function (r) {
            st.rows.push({ n: r.querySelector(".adn").value, k: r.querySelector(".adk").value, m: r.querySelector(".adm").value, s: r.querySelector(".ads").value, f: r.querySelector(".adf").value });
        });
        return st;
    }
    function setCaMode(m) {
        caMode = m === "add" ? "add" : "conv";
        document.querySelectorAll("#caMode button").forEach(function (x) {
            x.classList.toggle("on", x.getAttribute("data-m") === caMode);
        });
        $("caConv").hidden = caMode !== "conv";
        $("caAdd").hidden = caMode !== "add";
    }
    function setCalcState(st) {
        if (!st)
            return;
        CA_IDS.forEach(function (i) {
            $(i).value = (st.f && st.f[i]) || "";
        });
        $("caSarC").checked = !!st.sarC;
        $("caSarA").checked = !!st.sarA;
        $("caAdd").classList.toggle("sar-on", !!st.sarA);
        var rows = st.rows && st.rows.length ? st.rows : [{}, {}];
        $("adN").value = rows.length;
        adSet(rows.length);
        document.querySelectorAll("#adList .adrow").forEach(function (r, i) {
            var d = rows[i] || {};
            if (d.n)
                r.querySelector(".adn").value = d.n;
            r.querySelector(".adk").value = d.k || "";
            r.querySelector(".adm").value = d.m || "";
            r.querySelector(".ads").value = d.s || "";
            r.querySelector(".adf").value = d.f || "";
        });
        setCaMode(st.mode);
        caCalc();
        adCalc();
    }
    function saveCalc() {
        if (!calcReady || savePaused)
            return;
        clearTimeout(calcT);
        calcT = setTimeout(function () {
            try {
                localStorage.setItem("dcrc:calc", JSON.stringify(getCalcState()));
            }
            catch (e) {
            }
        }, 300);
    }
    function caOpen(o) {
        $("calcDrawer").classList.toggle("open", o);
        $("calcDrawer").setAttribute("aria-hidden", o ? "false" : "true");
        $("calcScrim").hidden = !o;
        if (o) {
            syncPre();
            caCalc();
            (caMode === "add" ? document.querySelector("#adList .adk") : $("ca_acre")).focus();
        }
    }

    // ======================================================================
    // EVENT WIRING & START-UP
    // ======================================================================
    $("ns").addEventListener("input", function () {
        setN("ns", "sellers", "Seller");
    });
    $("ns").addEventListener("change", function () {
        if (!(+$("ns").value >= 1))
            $("ns").value = 1;
        setN("ns", "sellers", "Seller");
    });
    $("nb").addEventListener("input", function () {
        setN("nb", "buyers", "Purchaser");
    });
    $("nb").addEventListener("change", function () {
        if (!(+$("nb").value >= 1))
            $("nb").value = 1;
        setN("nb", "buyers", "Purchaser");
    });
    $("cons").addEventListener("change", function () {
        $("consBox").classList.toggle("hide", $("cons").value !== "yes");
        calc();
    });
    document.querySelectorAll("input,select").forEach(function (e) {
        e.addEventListener("input", calc);
        e.addEventListener("change", calc);
    });
    $("addx").addEventListener("click", function () {
        addExp();
    });
    $("area").addEventListener("input", onAreaChange);
    $("areaUnit").addEventListener("change", function () {
        $("area").value = "";
        syncAreaInput();
        onAreaChange();
    });
    document.querySelectorAll("#smode button").forEach(function (b) {
        b.addEventListener("click", function () {
            var m = b.getAttribute("data-m");
            if (m === mode)
                return;
            mode = m;
            document.querySelectorAll("#smode button").forEach(function (x) {
                x.classList.toggle("on", x === b);
            });
            if (m === "pct")
                document.querySelectorAll(".pp").forEach(function (p) {
                    p.value = Math.round(parseFloat(p.value) || 0);
                });
            refreshAreas();
            calc();
        });
    });
    $("clr").addEventListener("click", resetAll);
    window.addEventListener("beforeprint", prepPrint);
    $("print").addEventListener("click", function () {
        if (NATIVE) {
            $("print").disabled = true;
            sharePdf().catch(function (e) {
                if (!e || !/cancel/i.test(String(e.message || e)))
                    alert("Could not create the PDF: " + (e && e.message ? e.message : e));
            }).then(function () {
                $("print").disabled = false;
            });
            return;
        }
        prepPrint();
        window.print();
    });
    if (NATIVE) {
        document.body.classList.add("native");
        $("print").textContent = "Share receipt (PDF)";
    }
    $("seq").addEventListener("click", function () {
        equalize("sellers");
    });
    $("beq").addEventListener("click", function () {
        equalize("buyers");
    });
    // Typing helpers: thousands separators on money fields and select-all when a field is focused.
    document.addEventListener("input", function (e) {
        if (e.target.matches && e.target.matches("[data-money]"))
            fmtMoneyEl(e.target);
    });
    function isTextBox(t) {
        return t && t.tagName === "INPUT" && /^(text|number|search)$/.test(t.type) && !t.readOnly;
    }
    var fromMouse = null;
    document.addEventListener("mousedown", function (e) {
        fromMouse = isTextBox(e.target) && document.activeElement !== e.target ? e.target : null;
    }, true);
    document.addEventListener("mouseup", function (e) {
        if (fromMouse && e.target === fromMouse)
            e.preventDefault(); // keep the selection a click would otherwise remove
        fromMouse = null;
    }, true);
    document.addEventListener("focusin", function (e) {
        if (isTextBox(e.target)) {
            try {
                e.target.select();
            }
            catch (x) {
            }
        }
    });
    parties(1, "sellers", "Seller");
    parties(1, "buyers", "Purchaser");
    $("out").addEventListener("click", function (e) {
        var sm = e.target.closest && e.target.closest(".whosum");
        if (sm) {
            whoOpen = !sm.parentNode.open;
            return;
        }
        var b = e.target.closest && e.target.closest(".flip");
        if (!b)
            return;
        var k = b.getAttribute("data-k");
        if (k.indexOf("x:") === 0) {
            var r = document.querySelectorAll("#xlist .xrow")[+k.slice(2)];
            if (r) {
                r.dataset.side = r.dataset.side === "s" ? "p" : "s";
                r.children[2].textContent = r.dataset.side === "s" ? "Seller \u21c4" : "Purchaser \u21c4";
            }
        }
        else
            payer[k] = payer[k] === "s" ? "p" : "s";
        calc();
    });
    $("caseSave").addEventListener("click", function () {
        cmsg(caseSaveAs($("caseName").value));
    });
    $("caseLoad").addEventListener("click", function () {
        var k = $("caseList").value;
        var c = cases()[k];
        if (!c) {
            cmsg("Select a saved case to load.");
            return;
        }
        setState(c);
        $("caseName").value = k;
        calc();
        cmsg("Loaded \u201c" + k + "\u201d.");
    });
    $("caseDup").addEventListener("click", function () {
        cmsg(caseDuplicate($("caseList").value));
    });
    $("caseRen").addEventListener("click", function () {
        var k = $("caseList").value;
        if (!k) {
            cmsg("Select a saved case to rename.");
            return;
        }
        var nn = prompt("Rename case", k);
        if (nn !== null)
            cmsg(caseRename(k, nn));
    });
    $("caseDel").addEventListener("click", function () {
        var k = $("caseList").value;
        if (!k) {
            cmsg("Select a saved case to delete.");
            return;
        }
        if (confirm("Delete saved case \u201c" + k + "\u201d?"))
            cmsg(caseDelete(k));
    });
    $("caseFolder").addEventListener("click", fsPick);
    $("caseReconnect").addEventListener("click", fsReconnect);
    $("caseSync").addEventListener("click", function () {
        fsSync().then(function (n) {
            dmsg(n ? n + " case" + (n === 1 ? "" : "s") + " loaded from the folder." : "Folder and browser are already in sync.");
        });
    });
    $("caseSearch").addEventListener("input", function () {
        listCases($("caseList").value);
    });
    $("copy").addEventListener("click", function () {
        var b = $("copy");
        var done = function () {
            b.textContent = "Copied \u2713";
            setTimeout(function () {
                b.textContent = "Copy summary";
            }, 1500);
        };
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(summaryText).then(done, function () {
                fbCopy(summaryText, done);
            });
        }
        else
            fbCopy(summaryText, done);
    });
    [["sqmPre", "sqm"], ["caMarla", "sqm"], ["apkPre", "apk"], ["caAcre", "apk"]].forEach(function (p) {
        $(p[0]).addEventListener("change", function () {
            if (this.value) {
                $(p[1]).value = this.value;
                unitsChanged();
            }
        });
    });
    ["sqm", "mpk", "apk"].forEach(function (i) {
        $(i).addEventListener("input", unitsChanged);
    });
    $("caSarA").addEventListener("change", function () {
        $("caAdd").classList.toggle("sar-on", this.checked);
        adCalc();
    });
    $("adN").addEventListener("input", function () {
        var n = Math.floor(+$("adN").value);
        if (n >= 1)
            adSet(n);
    });
    $("adN").addEventListener("change", function () {
        if (!(+$("adN").value >= 1))
            $("adN").value = 1;
        adSet(Math.floor(+$("adN").value));
    });
    $("adClear").addEventListener("click", function () {
        document.querySelectorAll("#adList .adrow").forEach(function (r, i) {
            r.querySelector(".adn").value = "Person " + (i + 1);
            ["adk", "adm", "ads", "adf"].forEach(function (k) {
                r.querySelector("." + k).value = "";
            });
        });
        adCalc();
    });
    $("adUse").addEventListener("click", function () {
        var T = adCalc();
        if (!(T > 0))
            return;
        $("areaUnit").value = "manual";
        syncAreaInput();
        $("area").value = fmtManual(T);
        onAreaChange();
        calc();
        caOpen(false);
    });
    document.querySelectorAll("#caMode button").forEach(function (b) {
        b.addEventListener("click", function () {
            setCaMode(b.getAttribute("data-m"));
            (caMode === "add" ? document.querySelector("#adList .adk") : $("ca_acre")).focus();
            saveCalc();
        });
    });
    adRow("Person 1");
    adRow("Person 2");
    $("openCalc").addEventListener("click", function () {
        caOpen(true);
    });
    $("calcClose").addEventListener("click", function () {
        caOpen(false);
    });
    $("calcScrim").addEventListener("click", function () {
        caOpen(false);
    });
    document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && $("calcDrawer").classList.contains("open"))
            caOpen(false);
    });
    ["ca_acre", "ca_kanal", "ca_marla", "ca_sar", "ca_sqft"].forEach(function (i) {
        $(i).addEventListener("input", caCalc);
    });
    $("caSarC").addEventListener("change", caCalc);
    $("caCalc").addEventListener("click", caCalc);
    $("caClear").addEventListener("click", function () {
        ["ca_acre", "ca_kanal", "ca_marla", "ca_sar", "ca_sqft"].forEach(function (i) {
            $(i).value = "";
        });
        caCalc();
    });
    $("caUse").addEventListener("click", function () {
        caCalc();
        if (!(caT > 0))
            return;
        $("areaUnit").value = "manual";
        syncAreaInput();
        $("area").value = fmtManual(caT);
        onAreaChange();
        calc();
        caOpen(false);
    });
    $("addd").addEventListener("click", function () {
        addDetail();
    });
    $("incWhoPrint").addEventListener("change", function () {
        syncNoWho();
        calc();
    });
    $("incWhoCopy").addEventListener("change", calc);
    window.addEventListener("afterprint", function () {
        prepping = false;
        if (wd && !wasO)
            wd.open = false;
        wd = null;
    });
    // Restore the calculator panel (kept until you press its Clear button).
    setCalcState(readJ("dcrc:calc"));
    calcReady = true;
    // Small API used by the self-test page (open the app with ?test, see tests.js).
    window.DCRC = {
        getState: getState,
        setState: setState,
        resetAll: resetAll,
        getCalcState: getCalcState,
        setCalcState: setCalcState,
        summary: function () {
            return summaryText;
        },
        pauseSave: function (p) {
            savePaused = !!p;
        },
        cases: cases,
        saveCase: caseSaveAs,
        duplicateCase: caseDuplicate,
        renameCase: caseRename,
        deleteCase: caseDelete,
        linkDir: fsLink,
        sharePdf: sharePdf
    };
    var a0 = readJ("dcrc:auto");
    listCases();
    fsRestore();
    if (a0)
        setState(a0);
    else
        calc();
})();

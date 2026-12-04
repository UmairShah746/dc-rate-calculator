/*
 * DC Rate Registry Calculator - self tests
 *
 * HOW TO RUN: open the calculator with ?test added to the address, e.g.
 *     DC Rate Registry Calculator.html?test
 * A results panel appears in the top-right corner (green = all passed).
 * Run it after every change. Nothing to install.
 *
 * The tests drive the real page (type into fields, click buttons) and compare the
 * results with known-good figures. Your own inputs, autosave, calculator panel and
 * rate settings are restored when the tests finish; saved cases created by the
 * tests are deleted again.
 */
(function () {
    var D = window.DCRC;
    var results = [];

    // ---------------------------------------------------------------- helpers
    function $(id) { return document.getElementById(id); }
    function fire(el, type) { el.dispatchEvent(new Event(type, { bubbles: true })); }
    function set(id, v) { var e = $(id); e.value = v; fire(e, "input"); fire(e, "change"); }
    function tick(id, on) { var e = $(id); e.checked = on; fire(e, "change"); }
    function click(id) { $(id).click(); }
    function txt(id) { return $(id).textContent.trim(); }
    function digits(t) { return parseInt(String(t).replace(/[^\d]/g, ""), 10) || 0; }
    function rowAmount(containerSel, label) {
        var rows = document.querySelectorAll(containerSel + " .res");
        for (var i = 0; i < rows.length; i++) {
            var first = rows[i].children[0].textContent.trim();
            if (first.indexOf(label) === 0)
                return digits(rows[i].children[1].textContent);
        }
        return null;
    }
    function check(name, got, want) {
        results.push({ name: name, ok: JSON.stringify(got) === JSON.stringify(want), got: got, want: want });
    }
    function test(name, fn) {
        try { fn(); }
        catch (e) { results.push({ name: name + " (crashed)", ok: false, got: String(e), want: "no error" }); }
    }

    // Rates the known examples were calculated with.
    var RATES = { sd: "1", tt: "1", um: "2", pl: "3600000", plf: "3600", plp: "0.1", c1: "2.75", c2: "11.5", k1: "1.25", k2: "10.5", fl: "500000", fh: "1600", fo: "1100", sqm: "272", mpk: "20", apk: "8" };
    function fresh() {
        D.resetAll();
        Object.keys(RATES).forEach(function (k) { set(k, RATES[k]); });
        tick("fbrHigher", true);
        tick("incWhoCopy", true);
    }
    function addExpense(name, amount) {
        click("addx");
        var rows = document.querySelectorAll("#xlist .xrow");
        var r = rows[rows.length - 1];
        r.children[0].value = name; fire(r.children[0], "input");
        r.children[1].value = amount; fire(r.children[1], "input");
        return r;
    }

    // ------------------------------------------------------------------ tests
    function runAll() {
        test("Starts with one seller and one purchaser", function () {
            fresh();
            check("sellers", document.querySelectorAll("#sellers .pb").length, 1);
            check("purchasers", document.querySelectorAll("#buyers .pb").length, 1);
        });

        test("Basic example: Rs 1,500,000 per marla x 10 marla", function () {
            fresh();
            set("rate", "1500000"); set("area", "10");
            check("property value", txt("sumValue"), "Rs 15,000,000");
            check("registry charges", txt("sumCharges"), "Rs 316,600");
            check("seller tax 236C", txt("sumSeller"), "Rs 412,500");
            check("purchaser tax 236K", txt("sumBuyer"), "Rs 187,500");
            check("grand total", txt("sumTotal"), "Rs 916,600");
        });

        test("Round up: 342,931 x 0-3-181 (3.6654 marla)", function () {
            fresh();
            set("rate", "342931"); set("areaUnit", "manual"); set("area", "0-3-181");
            check("area note", txt("areaTip"), "= 3.6654 marla");
            check("land value rounded up", txt("sumValue"), "Rs 1,256,980");
            check("grand total", txt("sumTotal"), "Rs 80,620");
        });

        test("Manual area 2-12-91", function () {
            fresh();
            set("areaUnit", "manual"); set("area", "2-12-91");
            check("marla equivalent", txt("areaTip"), "= 52.3346 marla");
        });

        test("Whole-number shares for 3 sellers (33 / 33 / 34)", function () {
            fresh();
            set("rate", "342931"); set("areaUnit", "manual"); set("area", "0-3-181"); set("ns", "3");
            var pct = [].map.call(document.querySelectorAll("#sellers .pp"), function (x) { return x.value; });
            var area = [].map.call(document.querySelectorAll("#sellers .pa"), function (x) { return x.value; });
            check("percentages", pct, ["33", "33", "34"]);
            check("areas add up to 997 sq ft", area, ["0-1-57", "0-1-57", "0-1-67"]);
        });

        test("Area mode: thirds balance to 33 / 33 / 34", function () {
            fresh();
            set("rate", "342931"); set("areaUnit", "manual"); set("area", "0-3-181"); set("ns", "3");
            click_mode("area");
            var pa = document.querySelectorAll("#sellers .pa");
            set_el(pa[0], "0-1-60"); set_el(pa[1], "0-1-60"); set_el(pa[2], "0-1-61");
            var pct = [].map.call(document.querySelectorAll("#sellers .pp"), function (x) { return x.value; });
            check("percentages", pct, ["33", "33", "34"]);
            check("no error", txt("serr"), "");
            check("status", txt("status"), "Shares balanced");
        });

        test("Area mode: error when areas do not add up", function () {
            fresh();
            set("rate", "342931"); set("areaUnit", "manual"); set("area", "0-3-181"); set("ns", "3");
            click_mode("area");
            var pa = document.querySelectorAll("#sellers .pa");
            set_el(pa[0], "0-1-60"); set_el(pa[1], "0-1-60"); set_el(pa[2], "0-1-30");
            check("error shown", txt("serr") !== "", true);
            check("status", txt("status"), "Check shares");
        });

        test("Who pays: sides add up to the grand total", function () {
            fresh();
            set("rate", "1234567"); set("areaUnit", "manual"); set("area", "7-3-91"); set("ns", "3"); set("nb", "3");
            var r = addExpense("Misc", "1000.4");
            r.children[2].click(); // give this expense to the seller
            var total = digits(txt("sumTotal")), sp = digits(txt("sumSellerPay")), pp = digits(txt("sumBuyerPay"));
            check("seller + purchaser = total", sp + pp, total);
            var W = "#out details.who";
            var sellers = [1, 2, 3].reduce(function (a, i) { return a + rowAmount(W, "Seller " + i); }, 0);
            var buyers = [1, 2, 3].reduce(function (a, i) { return a + rowAmount(W, "Purchaser " + i); }, 0);
            check("seller people add up to seller total", sellers, sp);
            check("purchaser people add up to purchaser total", buyers, pp);
            check("receipt total matches", digits(txt("total")), total);
            check("expense rounded up", rowAmount("#out", "Misc"), 1001);
        });

        test("Flip button moves 236C to the purchaser", function () {
            fresh();
            set("rate", "100000"); set("area", "10");
            set("cons", "yes"); set("carea", "1000"); set("crate", "1000"); set("map", "no");
            // value 2,000,000: map charge 2% = 40,000 and 236C 2.75% = 55,000 are the seller's by default
            check("seller pays map + 236C", txt("sumSellerPay"), "Rs 95,000");
            document.querySelector('#out .flip[data-k="c236"]').click();
            check("seller pays only map charge", txt("sumSellerPay"), "Rs 40,000");
        });

        test("FBR value: higher amount used for 236C/236K only", function () {
            fresh();
            set("rate", "1000000"); set("area", "10"); // property value 10,000,000
            set("fbr", "1200000"); set("fbrUnit", "marla"); // FBR value 12,000,000
            check("236C on FBR value", txt("sumSeller"), "Rs 330,000");
            check("236K on FBR value", txt("sumBuyer"), "Rs 150,000");
            check("stamp duty etc. still on property value", txt("sumCharges"), "Rs 211,600"); // 100,000 stamp + 100,000 TTIP + 10,000 PLRA + 1,600 fee
        });

        test("FBR value: lower than property value, higher-of ticked", function () {
            fresh();
            set("rate", "1000000"); set("area", "10");
            set("fbr", "8000000"); set("fbrUnit", "total");
            check("236C uses property value", txt("sumSeller"), "Rs 275,000");
            check("236K uses property value", txt("sumBuyer"), "Rs 125,000");
        });

        test("FBR value: forced when higher-of is unticked", function () {
            fresh();
            set("rate", "1000000"); set("area", "10");
            set("fbr", "8000000"); set("fbrUnit", "total"); tick("fbrHigher", false);
            check("236C uses FBR value", txt("sumSeller"), "Rs 220,000");
            check("236K uses FBR value", txt("sumBuyer"), "Rs 100,000");
            check("stamp duty unchanged", rowAmount("#out", "Stamp duty"), 100000);
        });

        test("Copy summary text", function () {
            fresh();
            set("rate", "1500000"); set("area", "10");
            var s = D.summary();
            check("has grand total", s.indexOf("GRAND TOTAL: Rs 916,600") >= 0, true);
            check("lists filer status", s.indexOf("Seller 1 (Filer)") >= 0, true);
            check("lists 236C and 236K", s.indexOf("236C: Rs 412,500") >= 0 && s.indexOf("236K: Rs 187,500") >= 0, true);
            tick("incWhoCopy", false);
            check("who section left out when unticked", D.summary().indexOf("Seller pays") < 0, true);
            check("grand total still there", D.summary().indexOf("GRAND TOTAL: Rs 916,600") >= 0, true);
        });

        test("Area calculator: unit conversion", function () {
            click("caClear");
            set("ca_acre", "1"); set("ca_kanal", "3"); set("ca_marla", "6"); set("ca_sqft", "121");
            check("acre", txt("ca_oAcre"), "1.4153");
            check("kanal", txt("ca_oKanal"), "11.3222");
            check("marla", txt("ca_oMarla"), "226.4449");
            check("sq ft", txt("ca_oSqft"), "61,593");
            check("K-M-F", txt("ca_oKmf"), "11-6-121");
        });

        test("Area calculator: sarsahi", function () {
            click("caClear");
            tick("caSarC", true);
            var cases = [["4", "120"], ["4.5", "136"], ["5", "151"], ["9", "272"]];
            cases.forEach(function (c) {
                set("ca_sar", c[0]);
                check(c[0] + " sarsahi = " + c[1] + " sq ft", txt("ca_oSqft"), c[1]);
            });
            set("ca_sar", "4.5");
            check("total sarsahi", txt("ca_oSar"), "4.5");
            tick("caSarC", false);
        });

        test("Area calculator: adding areas (1-3-151)", function () {
            click("caClear");
            document.querySelector('#caMode button[data-m="add"]').click();
            tick("caSarA", false);
            set("adN", "3");
            var rows = document.querySelectorAll("#adList .adrow");
            [["Ali", "0", "0", "90"], ["Bilal", "0", "2", "30"], ["Chaudhry", "1", "1", "31"]].forEach(function (v, i) {
                set_el(rows[i].querySelector(".adn"), v[0]);
                set_el(rows[i].querySelector(".adk"), v[1]);
                set_el(rows[i].querySelector(".adm"), v[2]);
                set_el(rows[i].querySelector(".adf"), v[3]);
            });
            check("total", txt("adTotal"), "1-3-151");
        });

        test("Area calculator: data is remembered until cleared", function () {
            document.querySelector('#caMode button[data-m="conv"]').click();
            set("ca_marla", "7");
            var saved = D.getCalcState();
            click("caClear");
            check("cleared", $("ca_marla").value, "");
            D.setCalcState(saved);
            check("restored", $("ca_marla").value, "7");
            check("rows restored", document.querySelectorAll("#adList .adrow").length, 3);
            check("names restored", document.querySelector("#adList .adn").value, "Ali");
        });

        test("Thousands separators on money fields", function () {
            fresh();
            set("rate", "1500000"); set("area", "10");
            check("rate shown with commas", $("rate").value, "1,500,000");
            check("calculation uses the plain number", txt("sumTotal"), "Rs 916,600");
            set("direct", "20000000.5");
            check("decimals kept", $("direct").value, "20,000,000.5");
            set("direct", "007");
            check("leading zeros dropped", $("direct").value, "7");
            set("direct", "");
            var r = addExpense("Fee", "12500");
            check("expense amount formatted", r.children[1].value, "12,500");
            check("expense counted", rowAmount("#out", "Fee"), 12500);
            check("saved state still loads", (function () {
                var st = D.getState(); D.setState(st); return $("rate").value;
            })(), "1,500,000");
        });

        test("Select-all when a field is focused", function () {
            fresh();
            set("rate", "1500000");
            var el = $("rate");
            el.dispatchEvent(new Event("focusin", { bubbles: true }));
            check("whole value selected", [el.selectionStart, el.selectionEnd], [0, el.value.length]);
        });

        test("Saved cases: save, duplicate, rename, search, delete", function () {
            var A = "__selftest A", B = "__selftest B";
            try {
                fresh();
                set("rate", "1500000"); set("area", "10");
                D.saveCase(A);
                var opt = [].map.call($("caseList").options, function (o) { return o.textContent; }).filter(function (t) { return t.indexOf(A) === 0; })[0] || "";
                check("label is Name | K-M-F | Total | DD/MM/YY", /^__selftest A \| 0-10-0 \| Rs 916,600 \| \d{2}\/\d{2}\/\d{2}$/.test(opt), true);
                D.duplicateCase(A);
                check("duplicate exists", !!D.cases()[A + " (copy)"], true);
                D.renameCase(A + " (copy)", B);
                check("renamed", !!D.cases()[B] && !D.cases()[A + " (copy)"], true);
                check("rename refuses an existing name", D.renameCase(B, A).indexOf("already exists") >= 0, true);
                set("caseSearch", "selftest b");
                var shown = [].map.call($("caseList").options, function (o) { return o.value; });
                check("search filters", shown, [B]);
            }
            finally {
                set("caseSearch", "");
                D.deleteCase(A); D.deleteCase(B); D.deleteCase(A + " (copy)");
            }
            check("test cases removed", !D.cases()[A] && !D.cases()[B], true);
        });
    }

    function set_el(el, v) { el.value = v; fire(el, "input"); fire(el, "change"); }
    function click_mode(m) { document.querySelector('#smode button[data-m="' + m + '"]').click(); }

    // ------------------------------------------------------------------ runner
    function render() {
        var failed = results.filter(function (r) { return !r.ok; });
        var box = document.createElement("div");
        box.id = "selftest";
        box.style.cssText = "position:fixed;top:10px;right:10px;z-index:99999;width:min(460px,94vw);max-height:90vh;overflow:auto;background:#fff;color:#111;border:3px solid " + (failed.length ? "#b42318" : "#0e7c4a") + ";border-radius:12px;padding:12px;font:13px/1.4 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.3)";
        var h = '<b style="font-size:15px">' + (failed.length ? failed.length + " of " + results.length + " checks FAILED" : "All " + results.length + " checks passed") + '</b> <button style="float:right" onclick="this.parentNode.remove()">Close</button><div style="margin-top:8px">';
        results.forEach(function (r) {
            h += '<div style="padding:2px 0;color:' + (r.ok ? "#0e7c4a" : "#b42318") + '">' + (r.ok ? "PASS " : "FAIL ") + r.name + (r.ok ? "" : " &mdash; got " + escapeHtml(JSON.stringify(r.got)) + ", expected " + escapeHtml(JSON.stringify(r.want))) + "</div>";
        });
        box.innerHTML = h + "</div>";
        document.body.appendChild(box);
        window.__testResults = { passed: results.length - failed.length, failed: failed.length, total: results.length, results: results };
        console.log("Self-test: " + window.__testResults.passed + "/" + results.length + " passed");
    }
    function escapeHtml(s) { return String(s).replace(/[&<>]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]; }); }

    function start() {
        if (!D) { alert("Self-test could not start: the calculator did not finish loading."); return; }
        var snap = D.getState();
        var calcSnap = D.getCalcState();
        D.pauseSave(true);
        try { runAll(); }
        finally {
            D.setState(snap);
            D.setCalcState(calcSnap);
            D.pauseSave(false);
        }
        render();
    }
    setTimeout(start, 80);
})();

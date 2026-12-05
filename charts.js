/*
  charts.js - Book World dashboard
  All the charts are drawn with amCharts 5.
  The data comes from the Flask API:  /api/dashboard?branch_id=..&category_id=..&quarter=..

  Flow:  page loads -> create the 6 charts once -> fetch data -> fill charts.
  When a filter / radio button / check box changes we only fetch (or redraw)
  the data, we do not create new charts.
*/

// ----------------------------------------------------------------------
// colors (same palette as style.css)
// ----------------------------------------------------------------------
const COLOR = {
    ink: 0x1d2b3a,
    gold: 0xe9b949,
    terracotta: 0xc4573a,
    teal: 0x2e6f7e,
    sage: 0x5f8a6e,
    navy: 0x3b4a6b,
    paper: 0xfffdf8
};

// one fixed color for every book category, used in the donut and the top books chart
const CATEGORY_COLOR = {
    "Fiction": COLOR.terracotta,
    "Non-Fiction": COLOR.gold,
    "Science & Technology": COLOR.teal,
    "Children": COLOR.sage,
    "Academic": COLOR.navy
};

// what the monthly chart shows for each radio button
const METRICS = {
    revenue: { title: "Revenue (USD)", axisFormat: "$#,###", label: v => money(v) },
    profit:  { title: "Net profit (USD)", axisFormat: "$#,###", label: v => money(v) },
    units:   { title: "Books sold (copies)", axisFormat: "#,###", label: v => num(v) + " copies" }
};

// chart objects that we need to reach again when the data changes
let monthlyRoot, monthlySeries, monthlyXAxis, monthlyYAxis, monthlyYTitle;
let categorySeries, categoryLegend, categoryTotal;
let branchSeries, branchYAxis;
let profitSeries, expenseSeries, profitXAxis;
let targetColumns, targetLine, targetXAxis;
let booksSeries, booksYAxis;

let currentData = null;     // last answer from the server
let requestCounter = 0;     // used to ignore old answers


// ----------------------------------------------------------------------
// small helpers
// ----------------------------------------------------------------------
function money(value) {
    return "$" + Math.round(Number(value) || 0).toLocaleString("en-US");
}

function num(value) {
    return Math.round(Number(value) || 0).toLocaleString("en-US");
}

// make a new amCharts root for a div and apply the theme
function newRoot(divId) {
    const root = am5.Root.new(divId);
    root.setThemes([am5themes_Animated.new(root)]);
    root.interfaceColors.set("text", am5.color(COLOR.ink));
    root.container.setAll({ fontFamily: "Segoe UI, Arial, sans-serif", fontSize: 12 });
    return root;
}

// axis titles
function addXTitle(root, axis, text) {
    axis.children.push(am5.Label.new(root, {
        text: text, x: am5.p50, centerX: am5.p50, fontWeight: "600", fontSize: 12
    }));
}

function addYTitle(root, axis, text) {
    const label = am5.Label.new(root, {
        text: text, rotation: -90, y: am5.p50, centerX: am5.p50, fontWeight: "600", fontSize: 12
    });
    axis.children.unshift(label);
    return label;
}

// bars of branches / categories that are not selected become lighter
function fadeUnselected(template) {
    template.adapters.add("fillOpacity", (value, target) => {
        const item = target.dataItem && target.dataItem.dataContext;
        return item && item.selected === false ? 0.3 : 1;
    });
}


// ----------------------------------------------------------------------
// CHART 1 - Monthly performance (line + area chart, radio buttons)
// ----------------------------------------------------------------------
function buildMonthlyChart() {
    const root = monthlyRoot = newRoot("monthlyChart");
    const chart = root.container.children.push(am5xy.XYChart.new(root, {
        panX: false, panY: false, wheelX: "none", wheelY: "none"
    }));

    const cursor = chart.set("cursor", am5xy.XYCursor.new(root, { behavior: "none" }));
    cursor.lineY.set("visible", false);

    monthlyXAxis = chart.xAxes.push(am5xy.CategoryAxis.new(root, {
        categoryField: "month",
        renderer: am5xy.AxisRendererX.new(root, { minGridDistance: 30 })
    }));
    monthlyYAxis = chart.yAxes.push(am5xy.ValueAxis.new(root, {
        renderer: am5xy.AxisRendererY.new(root, {}),
        numberFormat: "$#,###"
    }));
    addXTitle(root, monthlyXAxis, "Month (2026)");
    monthlyYTitle = addYTitle(root, monthlyYAxis, "Revenue (USD)");

    monthlySeries = chart.series.push(am5xy.LineSeries.new(root, {
        name: "Monthly value",
        xAxis: monthlyXAxis,
        yAxis: monthlyYAxis,
        valueYField: "value",
        categoryXField: "month",
        stroke: am5.color(COLOR.teal),
        fill: am5.color(COLOR.teal),
        tooltip: am5.Tooltip.new(root, { labelText: "{categoryX}: {label}" })
    }));
    monthlySeries.strokes.template.setAll({ strokeWidth: 3 });
    monthlySeries.fills.template.setAll({ visible: true, fillOpacity: 0.12 });
    monthlySeries.bullets.push(() => am5.Bullet.new(root, {
        sprite: am5.Circle.new(root, {
            radius: 5,
            fill: am5.color(COLOR.teal),
            stroke: am5.color(COLOR.paper),
            strokeWidth: 2
        })
    }));

    monthlySeries.appear(800);
    chart.appear(800, 100);
}


// ----------------------------------------------------------------------
// CHART 2 - Revenue by category (donut chart)
// ----------------------------------------------------------------------
function buildCategoryChart() {
    const root = newRoot("categoryChart");
    const chart = root.container.children.push(am5percent.PieChart.new(root, {
        layout: root.verticalLayout,
        radius: am5.percent(88),
        innerRadius: am5.percent(58)
    }));

    categorySeries = chart.series.push(am5percent.PieSeries.new(root, {
        valueField: "revenue",
        categoryField: "category",
        tooltip: am5.Tooltip.new(root, {
            labelText: "{category}: ${value.formatNumber('#,###')} ({valuePercentTotal.formatNumber('0.0')}%)"
        })
    }));

    // each category always gets its own color
    categorySeries.slices.template.adapters.add("fill", (fill, target) => {
        const item = target.dataItem && target.dataItem.dataContext;
        return am5.color(item ? CATEGORY_COLOR[item.category] : COLOR.teal);
    });
    categorySeries.slices.template.setAll({ stroke: am5.color(COLOR.paper), strokeWidth: 2 });
    fadeUnselected(categorySeries.slices.template);

    // no labels on the slices, the legend explains them
    categorySeries.labels.template.set("forceHidden", true);
    categorySeries.ticks.template.set("forceHidden", true);

    // text in the middle of the donut
    categoryTotal = categorySeries.children.push(am5.Label.new(root, {
        text: "", textAlign: "center", centerX: am5.p50, centerY: am5.p50, fontSize: 15, fontWeight: "600"
    }));

    categoryLegend = chart.children.push(am5.Legend.new(root, {
        centerX: am5.p50, x: am5.p50,
        layout: am5.GridLayout.new(root, { maxColumns: 2, fixedWidthGrid: true })
    }));
    categoryLegend.labels.template.set("fontSize", 11);
    categoryLegend.valueLabels.template.set("fontSize", 11);
    categorySeries.set("legendLabelText", "{category}");
    categorySeries.set("legendValueText", "{valuePercentTotal.formatNumber('0.0')}%");

    categorySeries.appear(800, 100);
}


// ----------------------------------------------------------------------
// CHART 3 - Revenue by branch (horizontal bar chart)
// ----------------------------------------------------------------------
function buildBranchChart() {
    const root = newRoot("branchChart");
    const chart = root.container.children.push(am5xy.XYChart.new(root, {
        panX: false, panY: false, wheelX: "none", wheelY: "none"
    }));

    const xAxis = chart.xAxes.push(am5xy.ValueAxis.new(root, {
        min: 0,
        extraMax: 0.18,           // free space on the right for the value labels
        renderer: am5xy.AxisRendererX.new(root, { minGridDistance: 70 }),
        numberFormat: "$#,###"
    }));
    branchYAxis = chart.yAxes.push(am5xy.CategoryAxis.new(root, {
        categoryField: "branch",
        renderer: am5xy.AxisRendererY.new(root, { inversed: true, minGridDistance: 20 })
    }));
    addXTitle(root, xAxis, "Revenue (USD)");
    addYTitle(root, branchYAxis, "Branch");

    branchSeries = chart.series.push(am5xy.ColumnSeries.new(root, {
        name: "Revenue",
        xAxis: xAxis,
        yAxis: branchYAxis,
        valueXField: "revenue",
        categoryYField: "branch",
        tooltip: am5.Tooltip.new(root, { labelText: "{categoryY}: ${valueX.formatNumber('#,###')}" })
    }));
    branchSeries.columns.template.setAll({
        fill: am5.color(COLOR.terracotta),
        strokeOpacity: 0,
        cornerRadiusTR: 5, cornerRadiusBR: 5,
        height: am5.percent(65)
    });
    fadeUnselected(branchSeries.columns.template);

    // value written at the end of each bar
    branchSeries.bullets.push(() => am5.Bullet.new(root, {
        locationX: 1,
        sprite: am5.Label.new(root, {
            text: "{valueX.formatNumber('$#,###')}",
            populateText: true, centerY: am5.p50, dx: 6, fontSize: 11
        })
    }));

    branchSeries.appear(800);
    chart.appear(800, 100);
}


// ----------------------------------------------------------------------
// CHART 4 - Profit vs expenses (clustered column chart, check boxes)
// ----------------------------------------------------------------------
function buildProfitChart() {
    const root = newRoot("profitChart");
    const chart = root.container.children.push(am5xy.XYChart.new(root, {
        panX: false, panY: false, wheelX: "none", wheelY: "none"
    }));

    profitXAxis = chart.xAxes.push(am5xy.CategoryAxis.new(root, {
        categoryField: "branch",
        renderer: am5xy.AxisRendererX.new(root, { minGridDistance: 30 })
    }));
    const yAxis = chart.yAxes.push(am5xy.ValueAxis.new(root, {
        renderer: am5xy.AxisRendererY.new(root, {}),
        numberFormat: "$#,###"
    }));
    addXTitle(root, profitXAxis, "Branch");
    addYTitle(root, yAxis, "Amount (USD)");

    // helper because both series are almost the same
    function addColumns(name, field, color) {
        const series = chart.series.push(am5xy.ColumnSeries.new(root, {
            name: name,
            xAxis: profitXAxis,
            yAxis: yAxis,
            valueYField: field,
            categoryXField: "branch",
            tooltip: am5.Tooltip.new(root, { labelText: name + ": ${valueY.formatNumber('#,###')}" })
        }));
        series.columns.template.setAll({
            fill: am5.color(color), strokeOpacity: 0,
            cornerRadiusTL: 4, cornerRadiusTR: 4,
            width: am5.percent(85)
        });
        fadeUnselected(series.columns.template);
        series.appear(800);
        return series;
    }
    profitSeries = addColumns("Profit", "profit", COLOR.teal);
    expenseSeries = addColumns("Expenses", "expenses", COLOR.gold);

    chart.appear(800, 100);
}


// ----------------------------------------------------------------------
// CHART 5 - Actual revenue vs target (columns + line)
// ----------------------------------------------------------------------
function buildTargetChart() {
    const root = newRoot("targetChart");
    const chart = root.container.children.push(am5xy.XYChart.new(root, {
        panX: false, panY: false, wheelX: "none", wheelY: "none"
    }));

    targetXAxis = chart.xAxes.push(am5xy.CategoryAxis.new(root, {
        categoryField: "month",
        renderer: am5xy.AxisRendererX.new(root, { minGridDistance: 30 })
    }));
    const yAxis = chart.yAxes.push(am5xy.ValueAxis.new(root, {
        renderer: am5xy.AxisRendererY.new(root, {}),
        numberFormat: "$#,###"
    }));
    addXTitle(root, targetXAxis, "Month (2026)");
    addYTitle(root, yAxis, "Revenue (USD)");

    targetColumns = chart.series.push(am5xy.ColumnSeries.new(root, {
        name: "Actual revenue",
        xAxis: targetXAxis,
        yAxis: yAxis,
        valueYField: "revenue",
        categoryXField: "month",
        fill: am5.color(COLOR.navy),
        tooltip: am5.Tooltip.new(root, { labelText: "Actual: ${valueY.formatNumber('#,###')}" })
    }));
    targetColumns.columns.template.setAll({ strokeOpacity: 0, cornerRadiusTL: 4, cornerRadiusTR: 4, width: am5.percent(60) });

    // a month that is below its target is painted in red-orange
    targetColumns.columns.template.adapters.add("fill", (fill, target) => {
        const item = target.dataItem && target.dataItem.dataContext;
        if (item && item.revenue < item.target) {
            return am5.color(COLOR.terracotta);
        }
        return am5.color(COLOR.navy);
    });

    targetLine = chart.series.push(am5xy.LineSeries.new(root, {
        name: "Target",
        xAxis: targetXAxis,
        yAxis: yAxis,
        valueYField: "target",
        categoryXField: "month",
        stroke: am5.color(COLOR.gold),
        fill: am5.color(COLOR.gold),
        tooltip: am5.Tooltip.new(root, { labelText: "Target: ${valueY.formatNumber('#,###')}" })
    }));
    targetLine.strokes.template.setAll({ strokeWidth: 3, strokeDasharray: [6, 4] });
    targetLine.bullets.push(() => am5.Bullet.new(root, {
        sprite: am5.Circle.new(root, { radius: 4, fill: am5.color(COLOR.gold), stroke: am5.color(COLOR.paper), strokeWidth: 1.5 })
    }));

    // legend at the bottom, clicking an item hides / shows that series
    const legend = chart.children.push(am5.Legend.new(root, { centerX: am5.p50, x: am5.p50 }));
    legend.data.setAll(chart.series.values);

    targetColumns.appear(800);
    targetLine.appear(800);
    chart.appear(800, 100);
}


// ----------------------------------------------------------------------
// CHART 6 - Top 5 books (horizontal bar chart)
// ----------------------------------------------------------------------
function buildBooksChart() {
    const root = newRoot("booksChart");
    const chart = root.container.children.push(am5xy.XYChart.new(root, {
        panX: false, panY: false, wheelX: "none", wheelY: "none"
    }));

    const xAxis = chart.xAxes.push(am5xy.ValueAxis.new(root, {
        min: 0,
        extraMax: 0.2,
        renderer: am5xy.AxisRendererX.new(root, { minGridDistance: 50 }),
        numberFormat: "#,###"
    }));
    booksYAxis = chart.yAxes.push(am5xy.CategoryAxis.new(root, {
        categoryField: "title",
        renderer: am5xy.AxisRendererY.new(root, { inversed: true, minGridDistance: 20 })
    }));
    booksYAxis.get("renderer").labels.template.setAll({ fontSize: 11, oversizedBehavior: "truncate", maxWidth: 110 });
    addXTitle(root, xAxis, "Copies sold");
    addYTitle(root, booksYAxis, "Book");

    booksSeries = chart.series.push(am5xy.ColumnSeries.new(root, {
        name: "Copies sold",
        xAxis: xAxis,
        yAxis: booksYAxis,
        valueXField: "units",
        categoryYField: "title",
        tooltip: am5.Tooltip.new(root, {
            labelText: "{categoryY}\n{category}\n{valueX.formatNumber('#,###')} copies, revenue ${revenue.formatNumber('#,###')}"
        })
    }));
    booksSeries.columns.template.setAll({ strokeOpacity: 0, cornerRadiusTR: 5, cornerRadiusBR: 5, height: am5.percent(65) });

    // color by the category of the book
    booksSeries.columns.template.adapters.add("fill", (fill, target) => {
        const item = target.dataItem && target.dataItem.dataContext;
        return am5.color(item ? CATEGORY_COLOR[item.category] : COLOR.teal);
    });

    booksSeries.bullets.push(() => am5.Bullet.new(root, {
        locationX: 1,
        sprite: am5.Label.new(root, {
            text: "{valueX.formatNumber('#,###')}",
            populateText: true, centerY: am5.p50, dx: 5, fontSize: 11
        })
    }));

    booksSeries.appear(800);
    chart.appear(800, 100);
}


// ----------------------------------------------------------------------
// putting the data into the charts
// ----------------------------------------------------------------------
function drawKpis(k) {
    document.getElementById("kpiRevenue").textContent = money(k.revenue);
    document.getElementById("kpiExpenses").textContent = money(k.expenses);
    document.getElementById("kpiProfit").textContent = money(k.profit);
    document.getElementById("kpiMargin").textContent = (k.margin || 0).toFixed(1) + "%";
    document.getElementById("kpiUnits").textContent = num(k.units);
    document.getElementById("kpiTarget").textContent = (k.achievement || 0).toFixed(1) + "%";
}

// the monthly chart depends on the radio button, so it has its own function
function drawMonthly() {
    if (!currentData) return;
    const metric = document.querySelector('input[name="metric"]:checked').value;
    const cfg = METRICS[metric];

    const data = currentData.monthly.map(m => ({
        month: m.month,
        value: m[metric],
        label: cfg.label(m[metric])
    }));

    monthlyYAxis.set("numberFormat", cfg.axisFormat);
    monthlyYTitle.set("text", cfg.title);
    monthlyXAxis.data.setAll(data);
    monthlySeries.data.setAll(data);
}

function drawAll(data) {
    currentData = data;
    drawKpis(data.kpis);
    drawMonthly();

    categorySeries.data.setAll(data.categories);
    categoryLegend.data.setAll(categorySeries.dataItems);
    const total = data.categories.reduce((sum, c) => sum + c.revenue, 0);
    categoryTotal.set("text", "Total\n" + money(total));

    branchYAxis.data.setAll(data.branches);
    branchSeries.data.setAll(data.branches);

    profitXAxis.data.setAll(data.branches);
    profitSeries.data.setAll(data.branches);
    expenseSeries.data.setAll(data.branches);

    targetXAxis.data.setAll(data.monthly);
    targetColumns.data.setAll(data.monthly);
    targetLine.data.setAll(data.monthly);

    booksYAxis.data.setAll(data.topBooks);
    booksSeries.data.setAll(data.topBooks);
}

function showError(text) {
    const box = document.getElementById("errorBox");
    box.textContent = text;
    box.hidden = !text;
}

// ask the server for the data of the chosen filters
async function loadData() {
    const myRequest = ++requestCounter;
    const params = new URLSearchParams();
    const branch = document.getElementById("branchFilter").value;
    const category = document.getElementById("categoryFilter").value;
    const quarter = document.getElementById("quarterFilter").value;
    if (branch) params.append("branch_id", branch);
    if (category) params.append("category_id", category);
    if (quarter) params.append("quarter", quarter);

    try {
        const response = await fetch("/api/dashboard" + (params.toString() ? "?" + params : ""));
        if (!response.ok) throw new Error("Server answered " + response.status);
        const data = await response.json();
        if (myRequest !== requestCounter) return;      // a newer request was sent, ignore this one
        showError("");
        drawAll(data);
    } catch (err) {
        if (myRequest !== requestCounter) return;
        console.error(err);
        showError("Could not load the dashboard data. Please check that the server is running and try again.");
    }
}


// ----------------------------------------------------------------------
// start
// ----------------------------------------------------------------------
document.addEventListener("DOMContentLoaded", () => {
    if (!window.am5 || !window.am5xy || !window.am5percent) {
        showError("amCharts could not be loaded. Please check your internet connection and refresh.");
        return;
    }

    buildMonthlyChart();
    buildCategoryChart();
    buildBranchChart();
    buildProfitChart();
    buildTargetChart();
    buildBooksChart();

    // drop-down lists -> ask the server again
    ["branchFilter", "categoryFilter", "quarterFilter"].forEach(id => {
        document.getElementById(id).addEventListener("change", loadData);
    });

    document.getElementById("resetBtn").addEventListener("click", () => {
        ["branchFilter", "categoryFilter", "quarterFilter"].forEach(id => {
            document.getElementById(id).value = "";
        });
        // also put the radio button and the check boxes back to normal
        document.querySelector('input[name="metric"][value="revenue"]').checked = true;
        ["showProfit", "showExpenses"].forEach(id => { document.getElementById(id).checked = true; });
        profitSeries.show();
        expenseSeries.show();
        loadData();
    });

    // radio buttons -> only redraw the monthly chart, no new request needed
    document.querySelectorAll('input[name="metric"]').forEach(radio => {
        radio.addEventListener("change", drawMonthly);
    });

    // check boxes -> show or hide one series of the profit chart
    document.getElementById("showProfit").addEventListener("change", e => {
        e.target.checked ? profitSeries.show() : profitSeries.hide();
    });
    document.getElementById("showExpenses").addEventListener("change", e => {
        e.target.checked ? expenseSeries.show() : expenseSeries.hide();
    });

    loadData();
});

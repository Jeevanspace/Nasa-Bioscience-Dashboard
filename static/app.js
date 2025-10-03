// Global state for pagination
let currentQuery = "";
let currentPage = 1;
let totalResults = 0;

async function search(q = "", page = 1) {
    currentQuery = q;
    currentPage = page;
    
    // Clear detail view on new search
    document.getElementById("detail").innerHTML = "<div class='card'>Select a publication to see details</div>"; 
    // Also clear the graph area on a new search
    document.getElementById("graphArea").innerHTML = "<p style='padding: 20px; text-align: center; color: var(--secondary-accent);'>Select a publication to load its dependency tree.</p>";

    const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&page=${page}&per=10`);
    const data = await res.json();
    const results = data.results || [];
    totalResults = data.total || 0; // Assuming API returns total results count

    const out = document.getElementById("results");
    out.innerHTML = "";
    
    if (results.length === 0) {
        out.innerHTML = "<div class='result-card'>No results found. Try a different query.</div>";
    } else {
        results.forEach(r => {
            const el = document.createElement("div");
            el.className = "result-card";
            el.innerHTML = `
                <h4>${r.title || "Untitled"}</h4>
                <p>${(r.abstract || "").slice(0, 240)}${(r.abstract || "").length > 240 ? "..." : ""}</p>
                <div class="keywords">${(r.keywords || []).slice(0, 6).map(k => `<span class="keyword">${k}</span>`).join("")}</div>
                <small class="meta">ID: ${r.id} ${r._score ? (" • Relevance: " + Number(r._score).toFixed(3)) : ""}</small>
            `;
            el.addEventListener("click", () => loadDetail(r.id));
            out.appendChild(el);
        });
    }
    updatePager();
}

// --- NEW HELPER FUNCTIONS for Interactivity ---
function highlightKeyword(keyword) {
    const summaryEl = document.getElementById("summaryText");
    if (!summaryEl) return;

    // Use original text saved in data attribute
    let originalText = summaryEl.getAttribute('data-original-text');
    if (!originalText) return;

    // Escape regex characters
    const escapedKeyword = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Global, case-insensitive regex match
    const regex = new RegExp(`(${escapedKeyword})`, 'gi');
    
    // Apply highlighting class
    const highlightedText = originalText.replace(regex, '<span class="keyword-highlight">$1</span>');
    summaryEl.innerHTML = highlightedText;
}

function clearHighlights() {
    const summaryEl = document.getElementById("summaryText");
    if (!summaryEl) return;
    // Restore the original text
    const originalText = summaryEl.getAttribute('data-original-text');
    if (originalText) {
        summaryEl.innerHTML = originalText;
    }
}


// --- D3 Keyword Dependency Tree Visualization (with Animations) ---
function loadKeywordTree(pubId, relatedData) {
    const area = document.getElementById("graphArea");
    area.innerHTML = ""; // clear old graph

    if (!relatedData || relatedData.length === 0) {
        area.innerHTML = "<p style='padding: 20px; text-align: center; color: var(--secondary-accent);'>No closely related papers available to build a dependency tree.</p>";
        return;
    }

    const width = area.clientWidth;
    const height = area.clientHeight;
    const margin = { top: 20, right: 90, bottom: 30, left: 90 };
    const innerWidth = width - margin.left - margin.right;
    const innerHeight = height - margin.top - margin.bottom;

    const svg = d3.select("#graphArea").append("svg")
        .attr("width", width)
        .attr("height", height)
        .append("g")
        .attr("transform", `translate(${margin.left},${margin.top})`);

    // --- Data Transformation ---
    const rootNode = {
        name: `Publication ID: ${pubId}`,
        children: []
    };

    relatedData.forEach(r => {
        rootNode.children.push({
            name: r.title.slice(0, 40) + "...",
            id: r.id,
            value: 1 
        });
    });

    const root = d3.hierarchy(rootNode);
    const treeLayout = d3.tree().size([innerHeight, innerWidth]);

    treeLayout(root);

    // --- Drawing the Links (Edges) with Animation ---
    const link = svg.selectAll(".link")
        .data(root.links())
        .enter().append("path")
        .attr("class", "link")
        .attr("fill", "none")
        .attr("stroke", "#40454a")
        .attr("stroke-width", 1.5)
        .attr("d", d3.linkHorizontal()
            .x(d => d.y)
            .y(d => d.x))
        // Set up for "path drawing" animation
        .attr("stroke-dasharray", function() { return this.getTotalLength() + " " + this.getTotalLength(); })
        .attr("stroke-dashoffset", function() { return this.getTotalLength(); });
    
    // Animate the links drawing in
    link.transition()
        .duration(1000) // 1 second drawing time
        .delay((d, i) => i * 80) // Stagger the start time
        .attr("stroke-dashoffset", 0);


    // --- Drawing the Nodes with Animation ---
    const node = svg.selectAll(".node")
        .data(root.descendants())
        .enter().append("g")
        .attr("class", d => `node ${d.children ? "node--internal" : "node--leaf"}`)
        .attr("transform", d => `translate(${d.y},${d.x})`);

    // Node circle
    const nodeCircles = node.append("circle")
        .attr("r", 0) // Start with radius 0 for animation
        .attr("fill", d => d.parent ? "#007bff" : "#e0e0e0") 
        .attr("stroke", "#fff")
        .attr("stroke-width", 1.5)
        .style("cursor", "pointer")
        .on("click", (event, d) => {
            if (d.data.id) {
                loadDetail(d.data.id);
            }
        });

    // Animate nodes growing to full size
    nodeCircles.transition()
        .duration(500)
        .delay((d, i) => i * 80 + 500) // Start after links begin drawing
        .attr("r", 6);

    // *** APPLY PULSING ANIMATION TO THE ROOT NODE ***
    d3.select(nodeCircles.nodes()[0]) // The first node in the array is the root
        .attr("class", "pulsing-node"); 

    // Node text (Labels) - also transition for a smooth fade-in
    node.append("text")
        .attr("dy", "0.31em")
        .attr("x", d => d.children ? -8 : 8)
        .attr("text-anchor", d => d.children ? "end" : "start")
        .text(d => d.data.name)
        .attr("font-size", 12)
        .attr("fill", "#e0e0e0")
        .attr("opacity", 0) // Start hidden
        .transition()
        .duration(500)
        .delay((d, i) => i * 80 + 1000) // Start after circles finish growing
        .attr("opacity", 1);
}


// --- MODIFIED loadDetail function for interactivity ---
async function loadDetail(id) {
    const res = await fetch(`/api/pub/${id}`);
    if (!res.ok) return;
    const p = await res.json();

    const summaryContent = p.summary || p.abstract || "Summary not available.";

    const el = document.getElementById("detail");
    el.innerHTML = `
        <h3>${p.title || "Untitled"}</h3>
        <p><small class="meta">${p.journal || "No Journal Data"} ${p.year ? (" • " + p.year) : ""}</small></p>
        
        <div class="card">
            <strong>AI Summary / Abstract</strong>
            <p id="summaryText" data-original-text="${summaryContent}">${summaryContent}</p> 
        </div>
        
        <div class="card">
            <strong>Keywords: Click to Search, Hover to Highlight</strong> 
            <div id="detailKeywords" class="keywords"></div> 
        </div>

        ${p.url ? `<div class="card"><a href="${p.url}" target="_blank">🔗 View Full Text / External Repository</a></div>` : ""}
        
        <div class="card">
            <strong>Related Publications (by Keyword)</strong>
            <div id="relatedList" style="display:flex; flex-direction:column; gap:8px; margin-top:10px;">
                ${(p.related || []).length > 0 ? (p.related || []).map(r => `<div class="result-card related-item"><h4>${r.title}</h4></div>`).join("") : '<p>No closely related publications found.</p>'}
            </div>
        </div>
    `;

    // --- Render Interactive Keywords ---
    const keywordsContainer = document.getElementById("detailKeywords");
    (p.keywords || []).forEach(k => {
        const keywordSpan = document.createElement("span");
        keywordSpan.className = "keyword interactive-keyword"; // New class for hover style
        keywordSpan.textContent = k;
        
        // 1. Hover to Highlight
        keywordSpan.addEventListener("mouseover", () => highlightKeyword(k));
        keywordSpan.addEventListener("mouseout", clearHighlights);
        
        // 2. Click to Search
        keywordSpan.addEventListener("click", () => {
            document.getElementById("q").value = k; // Populate search box
            search(k, 1); // Run the search
        });
        
        keywordsContainer.appendChild(keywordSpan);
    });

    // Attach click events for related pubs
    const relatedElements = el.querySelectorAll("#relatedList .related-item");
    (p.related || []).forEach((r, i) => {
        if (relatedElements[i]) relatedElements[i].addEventListener("click", () => loadDetail(r.id));
    });

    // Automatically load the dependency tree
    loadKeywordTree(p.id, p.related);
}

function updatePager() {
    const pager = document.getElementById("pager");
    pager.innerHTML = "";
    if (totalResults > 10) {
        const totalPages = Math.ceil(totalResults / 10);
        const pageInfo = document.createElement("span");
        pageInfo.textContent = `Page ${currentPage} of ${totalPages} (${totalResults} total)`;
        pager.appendChild(pageInfo);

        if (currentPage > 1) {
            const prevBtn = document.createElement("button");
            prevBtn.textContent = "◀ Previous";
            prevBtn.onclick = () => search(currentQuery, currentPage - 1);
            pager.appendChild(prevBtn);
        }

        if (currentPage < totalPages) {
            const nextBtn = document.createElement("button");
            nextBtn.textContent = "Next ▶";
            nextBtn.onclick = () => search(currentQuery, currentPage + 1);
            pager.appendChild(nextBtn);
        }
    }
}

// --- Event Listeners ---
document.getElementById("searchBtn").addEventListener("click", () => {
    const q = document.getElementById("q").value;
    search(q, 1);
});

document.getElementById("q").addEventListener("keydown", (e) => {
    if (e.key === "Enter") document.getElementById("searchBtn").click();
});

// initial load
search();
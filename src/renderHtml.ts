interface CoordRow {
	id: number;
	image_name: string;
	raw_text: string;
	latitude: number | null;
	longitude: number | null;
	coord_format: string;
	raw_coord: string;
	created_at: string;
}

export function renderHtml(coords: Record<string, unknown>[]) {
	const rows = coords as unknown as CoordRow[];

	const tableRows =
		rows.length === 0
			? `<tr><td colspan="6" style="text-align:center;color:#999">No coordinates yet. Upload an image above.</td></tr>`
			: rows
					.map(
						(r) => `
        <tr>
          <td>${escapeHtml(r.image_name)}</td>
          <td>${r.latitude !== null ? r.latitude.toFixed(6) : "—"}</td>
          <td>${r.longitude !== null ? r.longitude.toFixed(6) : "—"}</td>
          <td>${escapeHtml(r.coord_format)}</td>
          <td><code>${escapeHtml(r.raw_coord)}</code></td>
          <td style="font-size:0.8em;color:#666">${escapeHtml(r.created_at)}</td>
        </tr>`
					)
					.join("");

	return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>OCR Coordinate Extractor</title>
    <link rel="stylesheet" type="text/css" href="https://static.integrations.cloudflare.com/styles.css">
    <style>
      .upload-box { border: 2px dashed #ccc; border-radius: 8px; padding: 2rem; text-align: center; margin: 1rem 0; }
      .upload-box:hover { border-color: #0E838F; }
      table { width: 100%; border-collapse: collapse; margin-top: 1rem; font-size: 0.9em; }
      th, td { padding: 0.5rem 0.75rem; border: 1px solid #ddd; text-align: left; }
      th { background: #f5f5f5; font-weight: 600; }
      #result { margin-top: 1rem; padding: 1rem; border-radius: 6px; display: none; }
      #result.success { background: #e8f5e9; border: 1px solid #4caf50; }
      #result.error { background: #ffeaea; border: 1px solid #f44336; }
      .spinner { display: none; }
      button:disabled .spinner { display: inline; }
      pre.raw { background: #f9f9f9; padding: 0.75rem; border-radius: 4px; white-space: pre-wrap; word-break: break-word; font-size: 0.8em; max-height: 200px; overflow-y: auto; }
    </style>
  </head>
  <body>
    <header>
      <img src="https://imagedelivery.net/wSMYJvS3Xw-n339CbDyDIA/30e0d3f6-6076-40f8-7abb-8a7676f83c00/public" />
      <h1>OCR Coordinate Extractor</h1>
    </header>
    <main>
      <p>Upload a photo containing coordinates (GPS, decimal degrees, DMS format). The image will be processed by <strong>Cloudflare Workers AI</strong> (free), extracted text will be scanned for coordinates, and results saved to D1.</p>

      <form id="uploadForm" enctype="multipart/form-data">
        <div class="upload-box">
          <input type="file" id="image" name="image" accept="image/jpeg,image/png,image/webp,image/gif" required />
          <br/><br/>
          <button type="submit" id="submitBtn">Extract Coordinates</button>
        </div>
      </form>

      <div id="result"></div>

      <h2>Saved Coordinates</h2>
      <table>
        <thead>
          <tr>
            <th>Image</th>
            <th>Latitude</th>
            <th>Longitude</th>
            <th>Format</th>
            <th>Raw</th>
            <th>Time</th>
          </tr>
        </thead>
        <tbody id="coordsBody">
          ${tableRows}
        </tbody>
      </table>

      <small class="blue" style="margin-top:1rem;display:block">
        <a target="_blank" href="/api/coordinates">View raw JSON</a> &bull;
        <a target="_blank" href="https://developers.cloudflare.com/workers-ai/">Cloudflare Workers AI docs</a>
      </small>
    </main>

    <script>
      document.getElementById('uploadForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = document.getElementById('submitBtn');
        const resultDiv = document.getElementById('result');
        btn.disabled = true;
        btn.textContent = 'Processing...';
        resultDiv.style.display = 'none';

        const formData = new FormData(e.target);
        try {
          const res = await fetch('/upload', { method: 'POST', body: formData });
          const data = await res.json();
          resultDiv.style.display = 'block';
          if (res.ok && !data.error) {
            resultDiv.className = 'success';
            const coords = data.coordinates || [];
            resultDiv.innerHTML = '<strong>' + (data.message || 'Done') + '</strong>' +
              (coords.length ? '<ul>' + coords.map(c =>
                '<li>' + c.raw + ' → lat: ' + (c.latitude?.toFixed(6) ?? '?') + ', lon: ' + (c.longitude?.toFixed(6) ?? '?') + ' (' + c.format + ')</li>'
              ).join('') + '</ul>' : '') +
              '<details><summary>Raw OCR text</summary><pre class="raw">' + escHtml(data.raw_text || '') + '</pre></details>';
            if (coords.length) setTimeout(() => location.reload(), 1500);
          } else {
            resultDiv.className = 'error';
            resultDiv.innerHTML = '<strong>Error:</strong> ' + escHtml(data.error || JSON.stringify(data));
          }
        } catch (err) {
          resultDiv.style.display = 'block';
          resultDiv.className = 'error';
          resultDiv.textContent = 'Request failed: ' + err;
        } finally {
          btn.disabled = false;
          btn.textContent = 'Extract Coordinates';
        }
      });

      function escHtml(s) {
        return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
      }
    </script>
  </body>
</html>`;
}

function escapeHtml(s: string): string {
	return String(s)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

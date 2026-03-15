import { renderHtml } from "./renderHtml";

interface CoordinateResult {
	latitude: number | null;
	longitude: number | null;
	format: string;
	raw: string;
}

/**
 * Extract coordinates from OCR text.
 * Supports decimal degrees, DMS, and GPS formats.
 */
function extractCoordinates(text: string): CoordinateResult[] {
	const results: CoordinateResult[] = [];

	// Decimal degrees: 55.7558, 37.6173  or  55.7558° N, 37.6173° E
	const decimalRegex =
		/(-?\d{1,3}\.\d+)\s*°?\s*([NS])?\s*[,;]\s*(-?\d{1,3}\.\d+)\s*°?\s*([EW])?/gi;
	let match: RegExpExecArray | null;
	while ((match = decimalRegex.exec(text)) !== null) {
		let lat = parseFloat(match[1]);
		let lon = parseFloat(match[3]);
		if (match[2] === "S") lat = -lat;
		if (match[4] === "W") lon = -lon;
		if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
			results.push({ latitude: lat, longitude: lon, format: "decimal", raw: match[0].trim() });
		}
	}

	// DMS: 55°45'21"N, 37°37'2"E
	const dmsRegex =
		/(\d{1,3})°\s*(\d{1,2})['′]\s*(\d{1,2}(?:\.\d+)?)["″]\s*([NS])\s*[,;]?\s*(\d{1,3})°\s*(\d{1,2})['′]\s*(\d{1,2}(?:\.\d+)?)["″]\s*([EW])/gi;
	while ((match = dmsRegex.exec(text)) !== null) {
		const latDeg = parseInt(match[1]);
		const latMin = parseInt(match[2]);
		const latSec = parseFloat(match[3]);
		const latDir = match[4].toUpperCase();
		const lonDeg = parseInt(match[5]);
		const lonMin = parseInt(match[6]);
		const lonSec = parseFloat(match[7]);
		const lonDir = match[8].toUpperCase();

		let lat = latDeg + latMin / 60 + latSec / 3600;
		let lon = lonDeg + lonMin / 60 + lonSec / 3600;
		if (latDir === "S") lat = -lat;
		if (lonDir === "W") lon = -lon;

		results.push({ latitude: lat, longitude: lon, format: "DMS", raw: match[0].trim() });
	}

	// GPS format: N 55° 45.350', E 037° 37.033'
	const gpsRegex =
		/([NS])\s*(\d{1,3})°\s*(\d{1,2}\.\d+)['′]\s*[,;]?\s*([EW])\s*(\d{1,3})°\s*(\d{1,2}\.\d+)['′]/gi;
	while ((match = gpsRegex.exec(text)) !== null) {
		const latDir = match[1].toUpperCase();
		const lonDir = match[4].toUpperCase();
		let lat = parseInt(match[2]) + parseFloat(match[3]) / 60;
		let lon = parseInt(match[5]) + parseFloat(match[6]) / 60;
		if (latDir === "S") lat = -lat;
		if (lonDir === "W") lon = -lon;

		results.push({ latitude: lat, longitude: lon, format: "GPS", raw: match[0].trim() });
	}

	return results;
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);

		// Handle image upload for OCR
		if (request.method === "POST" && url.pathname === "/upload") {
			return handleUpload(request, env);
		}

		// API: get stored coordinates as JSON
		if (url.pathname === "/api/coordinates") {
			const { results } = await env.DB.prepare(
				"SELECT * FROM coordinates ORDER BY created_at DESC LIMIT 50"
			).all();
			return Response.json(results);
		}

		// Main page: show upload form + stored coordinates
		const { results: coords } = await env.DB.prepare(
			"SELECT * FROM coordinates ORDER BY created_at DESC LIMIT 20"
		).all();

		return new Response(renderHtml(coords as Record<string, unknown>[]), {
			headers: { "content-type": "text/html" },
		});
	},
} satisfies ExportedHandler<Env>;

async function handleUpload(request: Request, env: Env): Promise<Response> {
	let formData: FormData;
	try {
		formData = await request.formData();
	} catch {
		return Response.json({ error: "Invalid form data" }, { status: 400 });
	}

	const file = formData.get("image") as File | null;
	if (!file) {
		return Response.json({ error: "No image provided" }, { status: 400 });
	}

	const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
	if (!allowedTypes.includes(file.type)) {
		return Response.json(
			{ error: "Unsupported image type. Use JPEG, PNG, WEBP, or GIF." },
			{ status: 400 }
		);
	}

	// Convert image to uint8 array for Workers AI
	const arrayBuffer = await file.arrayBuffer();
	const uint8Array = new Uint8Array(arrayBuffer);

	let ocrText: string;
	try {
		// Use Cloudflare Workers AI vision model (free tier)
		const aiResponse = await (env.AI as any).run("@cf/meta/llama-3.2-11b-vision-instruct", {
			messages: [
				{
					role: "user",
					content: [
						{
							type: "image",
							image: Array.from(uint8Array),
						},
						{
							type: "text",
							text: "Extract ALL text from this image exactly as written. Pay special attention to any coordinates, GPS data, latitude/longitude values, or location data. Output only the raw text found in the image, nothing else.",
						},
					],
				},
			],
		});

		ocrText = (aiResponse as any)?.response ?? "";
	} catch (err) {
		return Response.json(
			{ error: "AI OCR failed: " + String(err) },
			{ status: 500 }
		);
	}

	if (!ocrText.trim()) {
		return Response.json({ error: "No text found in image", raw_text: "" }, { status: 422 });
	}

	// Extract coordinates from OCR text
	const coordinates = extractCoordinates(ocrText);

	if (coordinates.length === 0) {
		return Response.json({
			message: "Text extracted but no coordinates found",
			raw_text: ocrText,
			coordinates: [],
		});
	}

	// Save each coordinate to D1
	const imageName = file.name || "unknown";
	const insertStmt = env.DB.prepare(
		"INSERT INTO coordinates (image_name, raw_text, latitude, longitude, coord_format, raw_coord) VALUES (?, ?, ?, ?, ?, ?)"
	);

	const insertions = coordinates.map((coord) =>
		insertStmt.bind(imageName, ocrText, coord.latitude, coord.longitude, coord.format, coord.raw)
	);

	await env.DB.batch(insertions);

	return Response.json({
		message: `Found ${coordinates.length} coordinate(s)`,
		raw_text: ocrText,
		coordinates,
	});
}

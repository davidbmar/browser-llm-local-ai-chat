/**
 * Demo tools — generic example tools demonstrating the tool calling framework.
 * Each tool shows a different approval mode: auto-approved, auto-approved, requires approval.
 */

export function register(ToolRegistry, ToolEngine) {
  // 1. Wikipedia Lookup (builtin, auto-approved)
  ToolEngine.registerBuiltin('wikipedia_lookup', async (args) => {
    const topic = args.topic;
    if (!topic) return 'No topic provided.';
    const encoded = encodeURIComponent(topic);
    const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}`);
    if (!res.ok) {
      if (res.status === 404) return `No Wikipedia article found for "${topic}".`;
      throw new Error(`Wikipedia API returned HTTP ${res.status}`);
    }
    const data = await res.json();
    let result = `**${data.title}**\n\n${data.extract || 'No summary available.'}`;
    if (data.content_urls?.desktop?.page) {
      result += `\n\nSource: ${data.content_urls.desktop.page}`;
    }
    return result;
  });

  ToolRegistry.register({
    name: 'wikipedia_lookup',
    description: 'Look up a topic on Wikipedia and return the summary. Use when the user asks about a topic you want to verify or provide factual context for.',
    autoApprove: true,
    parameters: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'The topic to look up, e.g. "Python programming language"' }
      },
      required: ['topic']
    },
    handler: { type: 'builtin', name: 'wikipedia_lookup' }
  });

  // 2. Calculator (builtin, auto-approved)
  // Uses strict regex validation to only allow safe numeric expressions
  ToolEngine.registerBuiltin('calculator', async (args) => {
    const expr = args.expression;
    if (!expr) return 'No expression provided.';
    // SECURITY: strict allowlist — only digits, basic operators, parens, dots, spaces
    if (!/^[\d\s+\-*/().,%^eE]+$/.test(expr)) {
      return `Invalid expression: "${expr}". Only numeric expressions with +, -, *, /, (), ., ^ are allowed.`;
    }
    try {
      const sanitized = expr.replace(/\^/g, '**');
      // Safe: input is validated by strict regex above (digits + operators only)
      const result = (0, eval)(sanitized); // indirect eval for strict numeric expressions
      if (typeof result !== 'number' || !isFinite(result)) {
        return `Expression "${expr}" did not produce a finite number.`;
      }
      return `${expr} = ${result}`;
    } catch (e) {
      return `Error evaluating "${expr}": ${e.message}`;
    }
  });

  ToolRegistry.register({
    name: 'calculator',
    description: 'Evaluate a mathematical expression and return the result. Supports basic arithmetic (+, -, *, /), exponentiation (^), and parentheses.',
    autoApprove: true,
    parameters: {
      type: 'object',
      properties: {
        expression: { type: 'string', description: 'The math expression to evaluate, e.g. "(2 + 3) * 4"' }
      },
      required: ['expression']
    },
    handler: { type: 'builtin', name: 'calculator' }
  });

  // 3. Weather (builtin, requires approval — demonstrates the approval flow)
  ToolEngine.registerBuiltin('weather', async (args) => {
    const location = args.location;
    if (!location) return 'No location provided.';

    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1`
    );
    if (!geoRes.ok) throw new Error(`Geocoding API returned HTTP ${geoRes.status}`);
    const geoData = await geoRes.json();

    if (!geoData.results || geoData.results.length === 0) {
      return `Could not find location "${location}".`;
    }

    const { latitude, longitude, name, country } = geoData.results[0];

    const wxRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&temperature_unit=celsius`
    );
    if (!wxRes.ok) throw new Error(`Weather API returned HTTP ${wxRes.status}`);
    const wxData = await wxRes.json();
    const current = wxData.current;

    const weatherCodes = {
      0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
      45: 'Foggy', 48: 'Depositing rime fog',
      51: 'Light drizzle', 53: 'Moderate drizzle', 55: 'Dense drizzle',
      61: 'Slight rain', 63: 'Moderate rain', 65: 'Heavy rain',
      71: 'Slight snow', 73: 'Moderate snow', 75: 'Heavy snow',
      80: 'Slight rain showers', 81: 'Moderate rain showers', 82: 'Violent rain showers',
      95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with heavy hail'
    };

    const condition = weatherCodes[current.weather_code] || `Code ${current.weather_code}`;
    const tempF = (current.temperature_2m * 9/5 + 32).toFixed(1);

    return [
      `**Weather for ${name}, ${country}**`,
      `Condition: ${condition}`,
      `Temperature: ${current.temperature_2m}\u00b0C (${tempF}\u00b0F)`,
      `Humidity: ${current.relative_humidity_2m}%`,
      `Wind: ${current.wind_speed_10m} km/h`
    ].join('\n');
  });

  ToolRegistry.register({
    name: 'weather',
    description: 'Get current weather for a location using the free Open-Meteo API (no API key required). Returns temperature, humidity, wind speed, and conditions.',
    autoApprove: false,
    parameters: {
      type: 'object',
      properties: {
        location: { type: 'string', description: 'City or place name, e.g. "San Francisco" or "Tokyo"' }
      },
      required: ['location']
    },
    handler: { type: 'builtin', name: 'weather' }
  });
}

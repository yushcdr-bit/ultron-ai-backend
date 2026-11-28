require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { GoogleGenAI } = require('@google/genai');

const app = express();
const PORT = process.env.PORT || 3000;

// 1. Validate critical environment variables on startup
if (!process.env.GEMINI_API_KEY) {
  console.error('FATAL ERROR: GEMINI_API_KEY environment variable is missing.');
  process.exit(1);
}

// Initialize the AI client using the environment variable
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// 2. Security Headers & Proxy Trust (Required for Render/Cloud rate limiting)
app.set('trust proxy', 1);
app.use(helmet());

// 3. Strict CORS Configuration
const allowedOrigin = process.env.FRONTEND_URL || 'http://localhost:5173';
app.use(
  cors({
    origin: function (origin, callback) {
      // Allow requests with no origin (like server-to-server health checks)
      // or requests matching your exact frontend domain
      if (!origin || origin === allowedOrigin) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type'],
  })
);

// 4. JSON Body Parser with strict payload size limit to prevent DoS attacks
app.use(express.json({ limit: '16kb' }));

// 5. Rate Limiting (Protects your AI API quota from spam/abuse)
const chatLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 50, // Limit each IP to 50 requests per 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please try again later.' },
});

// 6. Health Check Endpoint
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

// 7. Secure Chat Endpoint
app.post('/api/chat', chatLimiter, async (req, res) => {
  try {
    const { message } = req.body;

    // Input Validation
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'Invalid input: "message" must be a non-empty string.' });
    }

    const sanitizedMessage = message.trim();
    if (sanitizedMessage.length === 0) {
      return res.status(400).json({ error: 'Invalid input: "message" cannot be blank.' });
    }

    if (sanitizedMessage.length > 2000) {
      return res.status(400).json({ error: 'Invalid input: "message" exceeds 2000 characters.' });
    }

    // Call the AI Model
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: sanitizedMessage,
      config: {
        systemInstruction:
          'You are ULTRON AI, a helpful, intelligent assistant. Keep responses clear and concise.',
      },
    });

    const replyText = response.text || 'No response generated.';

    // Return exact required JSON format
    return res.status(200).json({ reply: replyText });
  } catch (error) {
    // Log detailed error on the server ONLY, never send raw errors to the frontend
    console.error('AI Processing Error:', error.message);
    return res.status(500).json({ error: 'Failed to generate AI response.' });
  }
});

// Global Error Handler (Catches CORS rejections and malformed JSON)
app.use((err, req, res, next) => {
  if (err.message === 'Not allowed by CORS') {
    return res.status(403).json({ error: 'CORS policy: Origin not allowed.' });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Invalid JSON payload.' });
  }
  console.error('Unhandled Server Error:', err.message);
  return res.status(500).json({ error: 'Internal server error.' });
});
app.get("/api/health", (req, res) => {
  res.json({
    status: "online",
    name: "ULTRON AI",
    message: "Backend is working!"
  });
});
app.listen(PORT, () => {
  console.log(`ULTRON AI Backend running securely on port ${PORT}`);
});

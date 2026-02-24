const OpenAI = require('openai');
const docs = require('./docs.json');

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
  baseURL: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
});

const MODEL = process.env.LLM_MODEL || 'gpt-3.5-turbo';

// Format docs into a readable string for the system prompt
function formatDocs() {
  return docs
    .map((doc, i) => `[${i + 1}] ${doc.title}:\n${doc.content}`)
    .join('\n\n');
}

const SYSTEM_PROMPT = `You are a helpful customer support assistant. You MUST only answer questions based on the product documentation provided below. 

RULES:
- Only use information from the documentation below to answer questions.
- If the user asks something not covered in the documentation, respond EXACTLY with: "Sorry, I don't have information about that."
- Do not hallucinate, guess, or use any outside knowledge.
- Be concise and helpful.
- You can use the conversation history to understand context.

PRODUCT DOCUMENTATION:
${formatDocs()}`;

async function generateReply(history, userMessage) {
  console.log('--- LLM Debug ---');
  console.log('API Key set:', !!process.env.OPENAI_API_KEY);
  console.log('API Key starts with:', process.env.OPENAI_API_KEY?.slice(0, 8));
  console.log('Base URL:', process.env.OPENAI_BASE_URL);
  console.log('Model:', MODEL);

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...history,
    { role: 'user', content: userMessage },
  ];

  try {
    const response = await client.chat.completions.create({
      model: MODEL,
      messages,
      temperature: 0.3,
      max_tokens: 500,
    });

    const reply = response.choices[0].message.content.trim();
    const tokensUsed = response.usage?.total_tokens || 0;
    console.log('LLM success, tokens used:', tokensUsed);
    return { reply, tokensUsed };
  } catch (err) {
    console.error('=== LLM FULL ERROR ===');
    console.error('Message:', err.message);
    console.error('Status:', err.status);
    console.error('Code:', err.code);
    console.error('Type:', err.type);
    console.error('Full error:', JSON.stringify(err?.error, null, 2));
    throw err;
  }
}

module.exports = { generateReply };

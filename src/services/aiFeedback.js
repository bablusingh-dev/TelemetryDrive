/**
 * AIFeedback Service
 * Handles external LLM calls to Gemini or OpenAI for driving safety feedback.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

// Keys for settings
const SETTINGS_KEYS = {
  PROVIDER: '@settings_ai_provider',
  API_KEY: '@settings_api_key',
  MODEL: '@settings_ai_model',
};

/**
 * Loads AI settings from AsyncStorage.
 * @returns {Promise<Object>}
 */
export async function getAISettings() {
  try {
    const provider = await AsyncStorage.getItem(SETTINGS_KEYS.PROVIDER) || 'gemini';
    const apiKey = await AsyncStorage.getItem(SETTINGS_KEYS.API_KEY) || '';
    const model = await AsyncStorage.getItem(SETTINGS_KEYS.MODEL) || 
      (provider === 'gemini' ? 'gemini-1.5-flash' : 'gpt-4o-mini');
      
    return { provider, apiKey, model };
  } catch (error) {
    console.error('Error loading AI settings:', error);
    return { provider: 'gemini', apiKey: '', model: 'gemini-1.5-flash' };
  }
}

/**
 * Saves AI settings to AsyncStorage.
 * @param {Object} settings 
 */
export async function saveAISettings({ provider, apiKey, model }) {
  try {
    if (provider) await AsyncStorage.setItem(SETTINGS_KEYS.PROVIDER, provider);
    if (apiKey !== undefined) await AsyncStorage.setItem(SETTINGS_KEYS.API_KEY, apiKey);
    if (model) await AsyncStorage.setItem(SETTINGS_KEYS.MODEL, model);
    console.log('AI Settings saved successfully.');
    return true;
  } catch (error) {
    console.error('Error saving AI settings:', error);
    return false;
  }
}

/**
 * Generates coaching tips by calling the external API key configured.
 * @param {Object} driveSummary - aggregated drive parameters
 * @returns {Promise<string>}
 */
export async function generateCoachingFeedback(driveSummary) {
  const { provider, apiKey, model } = await getAISettings();

  if (!apiKey || apiKey.trim() === '') {
    return 'Provide an API key in Settings to receive AI-generated coaching feedback.';
  }

  // Format events checklist for prompt
  const eventCounts = {};
  driveSummary.events.forEach(evt => {
    eventCounts[evt.type] = (eventCounts[evt.type] || 0) + 1;
  });

  const eventsList = Object.keys(eventCounts)
    .map(key => `${key}: ${eventCounts[key]} times`)
    .join(', ');

  const systemInstructions = 
    "You are a professional driving instructor. Analyze the following drive session statistics and generate exactly 2 short, encouraging, and constructive coaching sentences on how the driver can improve. Avoid generic safety boilerplate. Be direct and concise.";

  const promptText = `
    Session Statistics:
    - Duration: ${Math.round(driveSummary.duration / 60)} minutes
    - Distance: ${driveSummary.distance} km
    - Average Speed: ${driveSummary.avgSpeed} km/h
    - Max Acceleration/Braking Force: ${driveSummary.maxG}G
    - Safety Score: ${driveSummary.score}/100
    - Safety Rating: ${driveSummary.rating}
    - Detected Violations: ${eventsList || 'None (Perfect Drive!)'}

    Based on the above telemetry, write your 2-sentence feedback now.
  `;

  try {
    if (provider === 'gemini') {
      let activeModels = [];
      try {
        const listUrl = `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`;
        const listRes = await fetch(listUrl);
        const listJson = await listRes.json();
        activeModels = listJson?.models?.map(m => m.name.replace('models/', '')) || [];
        console.log('--- ACTIVE GEMINI MODELS ON THIS KEY ---');
        console.log(activeModels);
        console.log('----------------------------------------');
      } catch (listErr) {
        console.warn('Could not query active Gemini models:', listErr);
      }

      let chosenModel = model;
      if (activeModels.length > 0 && !activeModels.includes(model)) {
        // Find best fallback model
        const flashFallback = activeModels.find(m => m.includes('flash') && !m.includes('preview') && !m.includes('exp'));
        const anyFlash = activeModels.find(m => m.includes('flash'));
        const anyPro = activeModels.find(m => m.includes('pro'));
        const fallback = flashFallback || anyFlash || anyPro || activeModels[0];
        
        if (fallback) {
          console.log(`[AI Studio] Model "${model}" not found or deprecated. Auto-healing: switched to "${fallback}"`);
          chosenModel = fallback;
        }
      }

      return await callGeminiAPI(apiKey, chosenModel, systemInstructions, promptText);
    } else if (provider === 'openai') {
      return await callOpenAIAPI(apiKey, model, systemInstructions, promptText);
    }
    return 'Invalid AI provider selected.';
  } catch (err) {
    console.error('Error calling LLM API:', err);
    return `Failed to fetch AI feedback: ${err.message || err}`;
  }
}

/**
 * Executes a call to Google Gemini API.
 */
async function callGeminiAPI(apiKey, model, systemInstruction, prompt) {
  // Use stable v1 endpoint for standard models (like gemini-1.5-flash), and v1beta for preview/tuning/experimental models
  const apiVersion = (model.includes('preview') || model.includes('tuning') || model.includes('experimental')) ? 'v1beta' : 'v1';
  const url = `https://generativelanguage.googleapis.com/${apiVersion}/models/${model}:generateContent?key=${apiKey}`;
  
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { text: `${systemInstruction}\n\n${prompt}` }
          ]
        }
      ],
      generationConfig: {
        maxOutputTokens: 150,
        temperature: 0.7
      }
    })
  });

  if (!response.ok) {
    const errorJson = await response.json().catch(() => ({}));
    const message = errorJson?.error?.message || `HTTP ${response.status}`;
    throw new Error(`Gemini API Error: ${message}`);
  }

  const result = await response.json();
  const text = result?.candidates?.[0]?.content?.parts?.[0]?.text;
  
  if (!text) {
    throw new Error('Received empty response from Gemini API.');
  }

  return text.trim();
}

/**
 * Executes a call to OpenAI API.
 */
async function callOpenAIAPI(apiKey, model, systemInstruction, prompt) {
  const url = 'https://api.openai.com/v1/chat/completions';
  
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: model,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: prompt }
      ],
      max_tokens: 150,
      temperature: 0.7
    })
  });

  if (!response.ok) {
    const errorJson = await response.json().catch(() => ({}));
    const message = errorJson?.error?.message || `HTTP ${response.status}`;
    throw new Error(`OpenAI API Error: ${message}`);
  }

  const result = await response.json();
  const text = result?.choices?.[0]?.message?.content;
  
  if (!text) {
    throw new Error('Received empty response from OpenAI API.');
  }

  return text.trim();
}

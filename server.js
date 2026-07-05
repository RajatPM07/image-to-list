import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenerativeAI } from '@google/generative-ai';
import chokidar from 'chokidar';
import multer from 'multer';
import {
  atomicWriteJSON,
  loadJSONSafe,
  sanitizeBasename,
  fileKey,
  ledgerShouldProcess,
  removeNonJobPlaceholder
} from './lib/store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Initialize folders programmatically
const DATA_DIR = process.env.JOBLENS_DATA_DIR
  ? path.resolve(process.env.JOBLENS_DATA_DIR)
  : path.join(__dirname, 'data');
const SCREENSHOTS_DIR = path.join(DATA_DIR, 'screenshots');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const JOBS_FILE = path.join(DATA_DIR, 'jobs.json');
const PROCESSED_FILE = path.join(DATA_DIR, 'processed.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(SCREENSHOTS_DIR)) {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
}

// Default config
const DEFAULT_CONFIG = {
  screenshotFolder: '',
  geminiApiKey: '',
  groqApiKey: ''
};

// Default jobs
const DEFAULT_JOBS = [];

// Ledger of source screenshots we've already ingested, keyed by "filename:size".
// This is how we dedupe reliably: cloud sync rewrites file mtimes and re-emits
// "add" events on remount, so a timestamp-based check is unreliable.
let processedFiles = new Set();

// Load config. A corrupt config.json is preserved as a .corrupt-*.json backup
// rather than silently overwritten with defaults.
let config = DEFAULT_CONFIG;
{
  const { data, corrupt } = loadJSONSafe(CONFIG_FILE, DEFAULT_CONFIG);
  config = data;
  if (!fs.existsSync(CONFIG_FILE) && !corrupt) {
    atomicWriteJSON(CONFIG_FILE, config);
  }
}

// Load jobs. A corrupt jobs.json is preserved as a .corrupt-*.json backup and
// logged loudly instead of silently starting from an empty list.
let jobs = DEFAULT_JOBS;
{
  const { data, corrupt } = loadJSONSafe(JOBS_FILE, DEFAULT_JOBS);
  jobs = data;
  if (!fs.existsSync(JOBS_FILE) && !corrupt) {
    atomicWriteJSON(JOBS_FILE, jobs);
  }
}

// Load the processed-file ledger (which watched screenshots we've already ingested)
{
  const { data } = loadJSONSafe(PROCESSED_FILE, []);
  if (Array.isArray(data)) processedFiles = new Set(data);
}

// Helper to save data
const saveConfig = () => {
  atomicWriteJSON(CONFIG_FILE, config);
};

const saveJobs = () => {
  atomicWriteJSON(JOBS_FILE, jobs);
};

const saveProcessed = () => {
  atomicWriteJSON(PROCESSED_FILE, [...processedFiles]);
};

// Record that we've handled a source screenshot so it is never re-ingested.
const markProcessed = (filePath, size) => {
  processedFiles.add(fileKey(path.basename(filePath), size));
  saveProcessed();
};

const app = express();
app.use(cors());
app.use(express.json());

// Serve static dashboard files
app.use(express.static(path.join(__dirname, 'public')));
// Serve local copies of screenshots
app.use('/screenshots', express.static(SCREENSHOTS_DIR));

// Configure multer for manual screenshot uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, SCREENSHOTS_DIR);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const safeOriginalName = sanitizeBasename(file.originalname);
    cb(null, uniqueSuffix + path.extname(safeOriginalName));
  }
});
const upload = multer({ storage });

// Setup folder watcher
let watcher = null;

const startWatching = () => {
  if (watcher) {
    watcher.close();
    watcher = null;
  }

  const folderToWatch = config.screenshotFolder;
  if (!folderToWatch || !fs.existsSync(folderToWatch)) {
    console.log(`Watcher not started: folder "${folderToWatch}" does not exist or is not configured.`);
    return;
  }

  // Seed the ledger with everything already in the folder so the watcher only
  // auto-imports screenshots that arrive AFTER startup. Without this, a Google
  // Drive remount re-emits "add" for every existing file and would flood the
  // tracker. The manual "Scan folder" endpoint still imports these on demand.
  try {
    for (const name of fs.readdirSync(folderToWatch)) {
      try {
        const st = fs.statSync(path.join(folderToWatch, name));
        if (st.isFile()) processedFiles.add(fileKey(name, st.size));
      } catch (e) { /* skip unreadable entries */ }
    }
    saveProcessed();
  } catch (e) {
    console.error('Failed to seed processed-file ledger:', e);
  }

  console.log(`Starting to watch folder: ${folderToWatch}`);
  // Watch for new images
  watcher = chokidar.watch(folderToWatch, {
    ignored: /(^|[\/\\])\../, // ignore dotfiles
    persistent: true,
    ignoreInitial: true, // Only watch for new files added after start
    depth: 0, // only watch root of folder to prevent recursive performance issues
    awaitWriteFinish: {
      // Wait for the file to stop growing before reading it. Cloud sync writes
      // files incrementally, so this prevents processing a half-downloaded image.
      stabilityThreshold: 2000,
      pollInterval: 200
    }
  });

  watcher.on('add', async (filePath) => {
    const ext = path.extname(filePath).toLowerCase();
    const imageExtensions = ['.png', '.jpg', '.jpeg', '.webp', '.heic', '.heif'];
    if (!imageExtensions.includes(ext)) return;

    try {
      const stats = fs.statSync(filePath);

      // Dedupe on identity, not timestamp. If we've already ingested this exact
      // file (or it was seeded at startup / re-added by a cloud remount), skip it.
      const shouldProcess = ledgerShouldProcess(processedFiles, path.basename(filePath), stats.size);
      if (!shouldProcess) {
        return;
      }
      saveProcessed();

      console.log(`New screenshot detected: ${filePath}`);
      await processScreenshot(filePath);
    } catch (err) {
      console.error(`Error processing file ${filePath}:`, err);
    }
  });
};

// Initialize watcher on start
startWatching();

// Gemini Parser function
async function processScreenshot(filePath, originalName = '') {
  const filename = path.basename(filePath);
  const ext = path.extname(filePath).toLowerCase();
  
  // Create a unique local filename. Sanitize whichever raw name we were given
  // (client-supplied originalName, or the on-disk filename) so no traversal
  // or unexpected path segments ever reach the stored path.
  const safeBaseName = sanitizeBasename(originalName || filename);
  const localFilename = `${Date.now()}-${safeBaseName}`;
  const localDestPath = path.join(SCREENSHOTS_DIR, localFilename);
  
  // Copy screenshot to our local database storage
  fs.copyFileSync(filePath, localDestPath);
  console.log(`Copied screenshot to local store: ${localDestPath}`);

  // Base job template in case Gemini fails
  const newJobId = `job_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const placeholderJob = {
    id: newJobId,
    jobTitle: 'Processing...',
    company: 'Unknown Company',
    location: 'Unknown Location',
    salary: 'Not specified',
    url: null,
    source: 'Screenshot',
    descriptionSummary: 'Analyzing screenshot, please wait...',
    keyRequirements: [],
    screenshotPath: `/screenshots/${localFilename}`,
    dateAdded: new Date().toISOString(),
    status: 'To Apply',
    isJobPosting: true,
    notes: 'Auto-detected from screenshot folder.'
  };

// Groq Parser function (Fallback)
async function parseWithGroq(imagePath, mimeType) {
  if (!config.groqApiKey) {
    throw new Error('Groq API Key is not configured.');
  }

  const imageBuffer = fs.readFileSync(imagePath);
  const base64Image = imageBuffer.toString('base64');

  const prompt = `Analyze this screenshot and extract the details in JSON format. Return a JSON object with the following fields:
- isJobPosting (boolean, true if this is a screenshot of a job listing/posting, false if it is a general screenshot like payment transaction histories, product pages, chat logs, photos, memes, etc.)
- jobTitle (string, the title of the job, or null if not a job listing)
- company (string, the company name, or null if not a job listing)
- location (string, e.g. "Mountain View, CA" or "Remote" or "Hybrid", or null if not a job listing)
- salary (string, salary range if mentioned, or "Not specified", or null if not a job listing)
- url (string, any URL shown in the screenshot or null)
- source (string, e.g. "LinkedIn", "Indeed", "Google Careers", or "Unknown")
- descriptionSummary (string, a brief 2-3 sentence summary of the image content/job description)
- keyRequirements (array of strings, key requirements/skills if a job listing, otherwise empty array)

Do not add any markup or markdown outside the JSON. Return only the JSON object.`;

  const payload = {
    model: 'meta-llama/llama-4-scout-17b-16e-instruct',
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: prompt
          },
          {
            type: 'image_url',
            image_url: {
              url: `data:${mimeType};base64,${base64Image}`
            }
          }
        ]
      }
    ],
    response_format: {
      type: 'json_object'
    }
  };

  console.log('Sending image to Groq API (Fallback) for parsing...');
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.groqApiKey}`
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Groq API returned ${response.status}: ${errorText}`);
  }

  const resData = await response.json();
  const content = resData.choices[0].message.content;
  console.log('Groq raw response:', content);
  return JSON.parse(content);
}

  // Add the placeholder job so it appears in list immediately
  jobs.unshift(placeholderJob);
  saveJobs();

  if (!config.geminiApiKey) {
    console.warn('Cannot parse screenshot: Gemini API key is missing. Saving as placeholder.');
    placeholderJob.jobTitle = 'Unprocessed Job (No API Key)';
    placeholderJob.descriptionSummary = 'Please configure your Gemini API Key in Settings to extract details from screenshots.';
    saveJobs();
    return placeholderJob;
  }

  try {
    // Map mime types
    let mimeType = 'image/png';
    if (ext === '.jpg' || ext === '.jpeg') mimeType = 'image/jpeg';
    else if (ext === '.webp') mimeType = 'image/webp';
    else if (ext === '.heic') mimeType = 'image/heic';
    else if (ext === '.heif') mimeType = 'image/heif';

    const genAI = new GoogleGenerativeAI(config.geminiApiKey);
    const model = genAI.getGenerativeModel({
      model: 'gemini-3.5-flash',
      generationConfig: {
        responseMimeType: 'application/json',
      }
    });

    const imageBuffer = fs.readFileSync(localDestPath);
    const imagePart = {
      inlineData: {
        data: imageBuffer.toString('base64'),
        mimeType
      }
    };

    const prompt = `Analyze this screenshot and extract the details in JSON format. Return a JSON object with the following fields:
- isJobPosting (boolean, true if this is a screenshot of a job listing/posting, false if it is a general screenshot like payment transaction histories, product pages, chat logs, photos, memes, etc.)
- jobTitle (string, the title of the job, or null if not a job listing)
- company (string, the company name, or null if not a job listing)
- location (string, e.g. "Mountain View, CA" or "Remote" or "Hybrid", or null if not a job listing)
- salary (string, salary range if mentioned, or "Not specified", or null if not a job listing)
- url (string, any URL shown in the screenshot or null)
- source (string, e.g. "LinkedIn", "Indeed", "Google Careers", or "Unknown")
- descriptionSummary (string, a brief 2-3 sentence summary of the image content/job description)
- keyRequirements (array of strings, key requirements/skills if a job listing, otherwise empty array)

Do not add any markup or markdown outside the JSON. Return only the JSON object.`;

    let parsedData = null;
    let usedGroq = false;

    try {
      console.log(`Sending image to Gemini API for parsing...`);
      const result = await model.generateContent([prompt, imagePart]);
      const responseText = result.response.text();
      console.log('Gemini raw response:', responseText);
      parsedData = JSON.parse(responseText);
    } catch (geminiError) {
      console.warn(`Gemini parsing failed: ${geminiError.message}. Checking for Groq fallback...`);
      if (config.groqApiKey) {
        try {
          parsedData = await parseWithGroq(localDestPath, mimeType);
          usedGroq = true;
        } catch (groqError) {
          console.error('Groq fallback parsing failed as well:', groqError);
          throw new Error(`Both APIs failed. Gemini: ${geminiError.message}. Groq: ${groqError.message}`);
        }
      } else {
        throw geminiError;
      }
    }

    // Not a job posting? Drop it entirely — the tracker only holds jobs.
    // The AI classifies general screenshots (payments, chats, memes, etc.) as
    // isJobPosting=false; we remove the placeholder and delete the local copy
    // so non-job screenshots never pollute the list or accumulate as orphans.
    if (parsedData && parsedData.isJobPosting === false) {
      const wasRemoved = removeNonJobPlaceholder(jobs, newJobId, localDestPath);
      if (wasRemoved) {
        saveJobs();
      }
      console.log(`Skipped non-job screenshot: ${path.basename(filePath)}`);
      return null;
    }

    // Update job details in database
    const jobIndex = jobs.findIndex(j => j.id === newJobId);
    if (jobIndex !== -1) {
      jobs[jobIndex] = {
        ...jobs[jobIndex],
        isJobPosting: parsedData.isJobPosting !== undefined ? !!parsedData.isJobPosting : true,
        jobTitle: parsedData.jobTitle || (parsedData.isJobPosting === false ? 'General Screenshot' : 'Untitled Position'),
        company: parsedData.company || (parsedData.isJobPosting === false ? 'General' : 'Unknown Company'),
        location: parsedData.location || (parsedData.isJobPosting === false ? 'N/A' : 'Unknown Location'),
        salary: parsedData.salary || 'Not specified',
        url: parsedData.url || null,
        source: parsedData.source || 'Screenshot',
        descriptionSummary: parsedData.descriptionSummary || 'No description extracted.',
        keyRequirements: parsedData.keyRequirements || [],
        notes: usedGroq 
          ? 'Successfully extracted details using Groq API (Llama 4 Vision fallback).' 
          : 'Successfully extracted details using Gemini AI.'
      };
      saveJobs();
      console.log(`Job successfully parsed (${usedGroq ? 'Groq' : 'Gemini'}): ${parsedData.jobTitle} at ${parsedData.company}`);
      return jobs[jobIndex];
    }
  } catch (error) {
    console.error('Gemini parsing failed:', error);
    
    // Update placeholder to indicate error
    const jobIndex = jobs.findIndex(j => j.id === newJobId);
    if (jobIndex !== -1) {
      jobs[jobIndex].jobTitle = 'Unprocessed Job (Parsing Error)';
      jobs[jobIndex].descriptionSummary = 'Failed to extract text from the screenshot. You can manually enter details.';
      jobs[jobIndex].notes = `Error during parsing: ${error.message}`;
      saveJobs();
    }
  }
}

// REST API Endpoints

// Get all jobs
app.get('/api/jobs', (req, res) => {
  res.json(jobs);
});

// Create job manually
app.post('/api/jobs/manual', (req, res) => {
  const newJob = {
    id: `job_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    jobTitle: req.body.jobTitle || 'Untitled Position',
    company: req.body.company || 'Unknown Company',
    location: req.body.location || 'Unknown Location',
    salary: req.body.salary || 'Not specified',
    url: req.body.url || null,
    source: req.body.source || 'Manual Entry',
    descriptionSummary: req.body.descriptionSummary || '',
    keyRequirements: req.body.keyRequirements || [],
    screenshotPath: null,
    dateAdded: new Date().toISOString(),
    status: req.body.status || 'To Apply',
    isJobPosting: true,
    notes: req.body.notes || ''
  };

  jobs.unshift(newJob);
  saveJobs();
  res.status(201).json(newJob);
});

// Update a job
app.put('/api/jobs/:id', (req, res) => {
  const { id } = req.params;
  const index = jobs.findIndex(j => j.id === id);
  
  if (index === -1) {
    return res.status(404).json({ error: 'Job not found' });
  }

  jobs[index] = {
    ...jobs[index],
    ...req.body,
    // prevent updating ID or screenshotPath through simple updates
    id: jobs[index].id,
    screenshotPath: jobs[index].screenshotPath,
    dateAdded: jobs[index].dateAdded
  };

  saveJobs();
  res.json(jobs[index]);
});

// Delete a job
app.delete('/api/jobs/:id', (req, res) => {
  const { id } = req.params;
  const index = jobs.findIndex(j => j.id === id);

  if (index === -1) {
    return res.status(404).json({ error: 'Job not found' });
  }

  const job = jobs[index];
  
  // Clean up physical screenshot file if it exists
  if (job.screenshotPath) {
    const filename = path.basename(job.screenshotPath);
    const fullPath = path.join(SCREENSHOTS_DIR, filename);
    if (fs.existsSync(fullPath)) {
      try {
        fs.unlinkSync(fullPath);
        console.log(`Deleted screenshot file: ${fullPath}`);
      } catch (err) {
        console.error(`Failed to delete screenshot file: ${fullPath}`, err);
      }
    }
  }

  jobs.splice(index, 1);
  saveJobs();
  res.json({ message: 'Job deleted successfully' });
});

// Get Config
app.get('/api/config', (req, res) => {
  // Mask API keys for security
  const maskedKey = config.geminiApiKey 
    ? `${config.geminiApiKey.substring(0, 6)}...${config.geminiApiKey.substring(config.geminiApiKey.length - 4)}` 
    : '';

  const maskedGroqKey = config.groqApiKey 
    ? `${config.groqApiKey.substring(0, 6)}...${config.groqApiKey.substring(config.groqApiKey.length - 4)}` 
    : '';

  res.json({
    screenshotFolder: config.screenshotFolder,
    hasApiKey: !!config.geminiApiKey,
    maskedApiKey: maskedKey,
    hasGroqKey: !!config.groqApiKey,
    maskedGroqKey: maskedGroqKey
  });
});

// Update Config
app.post('/api/config', (req, res) => {
  const { screenshotFolder, geminiApiKey, groqApiKey } = req.body;

  if (screenshotFolder !== undefined) {
    config.screenshotFolder = screenshotFolder.trim();
  }

  // Only update API keys if a new one is provided (not masked/empty)
  if (geminiApiKey !== undefined && geminiApiKey.trim() !== '' && !geminiApiKey.includes('...')) {
    config.geminiApiKey = geminiApiKey.trim();
  } else if (geminiApiKey === '') {
    config.geminiApiKey = '';
  }

  if (groqApiKey !== undefined && groqApiKey.trim() !== '' && !groqApiKey.includes('...')) {
    config.groqApiKey = groqApiKey.trim();
  } else if (groqApiKey === '') {
    config.groqApiKey = '';
  }

  saveConfig();
  
  // Re-verify folder path
  const folderExists = config.screenshotFolder ? fs.existsSync(config.screenshotFolder) : false;

  // Restart watcher with new configuration
  startWatching();

  res.json({
    message: 'Configuration updated successfully',
    config: {
      screenshotFolder: config.screenshotFolder,
      hasApiKey: !!config.geminiApiKey,
      hasGroqKey: !!config.groqApiKey,
      folderExists
    }
  });
});

// Manual file upload fallback
app.post('/api/upload', upload.single('screenshot'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No screenshot uploaded' });
  }

  console.log(`Manual upload received: ${req.file.path}`);
  
  // Send immediate response so client doesn't time out
  // The processScreenshot function will update data/jobs.json asynchronously
  // We can return the placeholder first
  const dummyPlaceholder = await processScreenshot(req.file.path, req.file.originalname);
  res.status(202).json({ 
    message: 'Screenshot uploaded and processing started.',
    jobPlaceholder: dummyPlaceholder
  });
});

// Manual trigger folder scan
// Manual trigger folder scan with rate limit queueing and batch limits
app.post('/api/scan', async (req, res) => {
  const folder = config.screenshotFolder;
  if (!folder || !fs.existsSync(folder)) {
    return res.status(400).json({ error: 'Valid screenshot folder is not configured.' });
  }

  try {
    const files = fs.readdirSync(folder);
    const imageExtensions = ['.png', '.jpg', '.jpeg', '.webp', '.heic', '.heif'];

    // Gather file stats to sort by date modified
    const imageFiles = files
      .map(file => {
        const filePath = path.join(folder, file);
        try {
          const stat = fs.statSync(filePath);
          return { file, filePath, mtimeMs: stat.mtimeMs };
        } catch (e) {
          return null;
        }
      })
      .filter(item => item !== null && imageExtensions.includes(path.extname(item.file).toLowerCase()));

    // Sort newest first
    imageFiles.sort((a, b) => b.mtimeMs - a.mtimeMs);

    // Filter out already processed screenshots
    const unprocessed = imageFiles.filter(item => {
      return !jobs.some(j => j.screenshotPath && j.screenshotPath.includes(item.file));
    });

    const scanCount = unprocessed.length;
    if (scanCount === 0) {
      return res.json({ message: 'Scan complete. All screenshots in the folder have already been processed.' });
    }

    // Limit to a safe batch size of 15 per scan trigger to avoid rate limiting
    const BATCH_SIZE = 15;
    const batchToProcess = unprocessed.slice(0, BATCH_SIZE);

    // Process sequentially in the background with a delay (4.5 seconds) to respect Gemini Free Tier 15 RPM
    (async () => {
      console.log(`Starting background parsing of ${batchToProcess.length} screenshots...`);
      for (const item of batchToProcess) {
        try {
          console.log(`Background processing scanned file: ${item.file}`);
          // Mark in the ledger up front so the folder watcher won't also grab it.
          try {
            markProcessed(item.filePath, fs.statSync(item.filePath).size);
          } catch (e) { /* stat may fail if file vanished; processing will handle it */ }
          await processScreenshot(item.filePath, item.file);
          // Wait 4.5 seconds to respect Gemini 15 RPM limit (15 req / 60 sec = 1 req every 4 seconds)
          await new Promise(resolve => setTimeout(resolve, 4500));
        } catch (err) {
          console.error(`Error processing background file ${item.file}:`, err);
        }
      }
      console.log('Background batch scan completed.');
    })();

    res.json({ 
      message: `Scan initiated. Found ${scanCount} new screenshots. Parsing the top ${batchToProcess.length} newest files in the background (takes ~${batchToProcess.length * 4.5} seconds).` 
    });
  } catch (error) {
    res.status(500).json({ error: `Failed to scan directory: ${error.message}` });
  }
});

// Handle server fallback ports
const DEFAULT_PORT = 3000;
const startServer = (port) => {
  const server = app.listen(port, '127.0.0.1', () => {
    console.log(`Job Screenshot Tracker running at http://127.0.0.1:${port}`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`Port ${port} is in use, trying port ${port + 1}...`);
      startServer(port + 1);
    } else {
      console.error('Server error:', err);
    }
  });
};

startServer(DEFAULT_PORT);

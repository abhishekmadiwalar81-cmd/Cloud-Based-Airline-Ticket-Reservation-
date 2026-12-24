import { GoogleGenAI } from '@google/genai';

// Audio transcription and TTS require v1beta (SDK 3.0+ defaults to v1).
export const audioAi = new GoogleGenAI({
  apiKey: process.env['GEMINI_API_KEY'],
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export type AudioGuideMode = 'overview' | 'architecture' | 'podcast';
export type SingleVoice = 'Kore' | 'Puck' | 'Charon' | 'Zephyr';

export interface GuideScriptSection {
  title: string;
  speaker?: string;
  text: string;
}

export const AUDIO_SCRIPTS: Record<AudioGuideMode, { label: string; subtitle: string; sections: GuideScriptSection[] }> = {
  overview: {
    label: 'Project overview',
    subtitle: 'Clear 90-second summary of what Meridian Air does and how every role uses it.',
    sections: [
      {
        title: 'Introduction',
        text: 'Welcome to Meridian Air, a full-stack airline ticket reservation web application built to handle real end-to-end travel workflows across desktop and mobile.',
      },
      {
        title: 'Traveler booking journey',
        text: 'Travelers can search international and domestic routes from the landing page, filter results by date, price, stops, duration, and departure window, and compare four transparent fare tiers with baggage and refund rules. On the interactive seat map, travelers can choose business suites, economy seats, or paid extra-legroom and exit-row seats. When a seat is selected, the server places a temporary expiring hold so nobody else can grab it during checkout. After entering passenger details and completing payment through the clearly labeled sandbox payment provider, travelers receive a booking reference and a printable or downloadable e-ticket. From My Trips, they can inspect upcoming and past trips or cancel a booking with automatic fare-rule refund and credit checks.',
      },
      {
        title: 'Staff and administrator tools',
        text: 'Authorized airline staff get a dedicated operations console to schedule new flights, add routes, update gates or delays with live warnings about affected bookings, restrict or release seats, and search reservations. Administrators have an oversight dashboard with net revenue, load factor, cancellation monitoring, role management, audit logs, and provider status indicators.',
      },
    ],
  },
  architecture: {
    label: 'Technical deep dive',
    subtitle: 'Architecture, PostgreSQL schema, concurrency protection, API docs, and cloud deployment.',
    sections: [
      {
        title: 'Stack & database',
        text: 'Meridian Air runs on React 19, Vite, TypeScript, and Tailwind CSS on the frontend, paired with an Express REST API versioned at slash api slash v1. All persistent data lives in managed PostgreSQL via Drizzle ORM across thirteen normalized tables covering users, airports, aircraft, routes, flights, fares, seats, seat holds, bookings, passengers, payments, cancellations, and audit events.',
      },
      {
        title: 'Seat holds, payments & security',
        text: 'Concurrency safety is enforced on the server. Each seat hold uses a unique flight and seat constraint with an expiration timestamp. During payment confirmation, a PostgreSQL transaction atomically verifies seat availability and checks the idempotency key so retrying a payment never creates duplicate charges or double-booked seats. Raw card numbers, CVVs, and full passport numbers are never stored. Authentication supports Google Sign-In via Firebase ID token verification alongside scrypt-hashed email and password accounts using in-memory Bearer sessions, rate limiting, and role-based access control.',
      },
      {
        title: 'API docs, tests & deployment',
        text: 'The project ships with an OpenAPI specification and interactive Swagger UI at slash api slash docs, automated tests covering auth, pricing, seat maps, sandbox payments, and cancellation fare rules, a Docker Compose configuration with PostgreSQL and Redis, and AWS deployment guidance for ECR, ECS Fargate, RDS, ElastiCache, and S3.',
      },
    ],
  },
  podcast: {
    label: 'Two-host podcast',
    subtitle: 'Conversational walkthrough between two hosts covering features, security, and next steps.',
    sections: [
      {
        title: 'Opening',
        speaker: 'Alex',
        text: 'Welcome back! <breath> Today we are taking a quick tour of Meridian Air, a complete airline reservation app built end-to-end.',
      },
      {
        title: 'Why it stands out',
        speaker: 'Sam',
        text: 'Yeah, |mhm| what I really like is that it is not just a static mockup. It runs on a real PostgreSQL database with thirty-six seeded flights, real seat maps, and an expiring seat-hold system.',
      },
      {
        title: 'Booking flow',
        speaker: 'Alex',
        text: 'So when a traveler picks a window seat or an exit row, the backend locks it for ten minutes while they review passengers and check out through the sandbox payment screen.',
      },
      {
        title: 'Safety & retries',
        speaker: 'Sam',
        text: 'And even if two people try to confirm the same seat at the exact same second, atomic database updates stop double-booking, while idempotency keys make payment retries completely safe.',
      },
      {
        title: 'Staff, Admin & API',
        speaker: 'Alex',
        text: 'Plus, airline staff can manage schedules with booking-impact warnings, administrators get revenue metrics and role controls, and there is a full Swagger API console ready to test.',
      },
      {
        title: 'Closing',
        speaker: 'Sam',
        text: 'Everything from payments to email and S3 storage uses clean adapters in sandbox mode today, so hooking up live Stripe or AWS credentials later only takes environment variables.',
      },
    ],
  },
};

export async function generateProjectAudio(mode: AudioGuideMode, voice: SingleVoice) {
  const script = AUDIO_SCRIPTS[mode];
  const transcript = script.sections.map((s) => (s.speaker ? `${s.speaker}: ${s.text}` : s.text)).join('\n\n');

  if (mode === 'podcast') {
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-tts',
      input: script.sections.map((sec) => ({
        type: 'text' as const,
        text: `${sec.speaker}: ${sec.text}`,
        annotations: [
          {
            type: 'speech_metadata' as const,
            speaker: sec.speaker || 'Alex',
            style:
              sec.speaker === 'Alex'
                ? 'Warm, articulate technology podcast host'
                : 'Curious, knowledgeable engineering co-host',
          },
        ],
      })),
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: {
          speakers: [
            { speaker: 'Alex', voice: 'Puck' },
            { speaker: 'Sam', voice: 'Kore' },
          ],
        },
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      throw new Error('No audio returned from the speech generation service.');
    }

    return {
      mode,
      model: 'gemini-3.8-flash-tts',
      mimeType: audio.mime_type || 'audio/wav',
      audioBase64: audio.data,
      title: script.label,
      subtitle: script.subtitle,
      sections: script.sections,
      transcript,
    };
  }

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: transcript,
        annotations: [
          {
            type: 'speech_metadata',
            style: 'Clear, calm, articulate product narrator explaining software architecture',
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: 'en-US',
          voice,
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('No audio returned from the speech generation service.');
  }

  return {
    mode,
    model: 'gemini-3.8-flash-lite-tts',
    mimeType: audio.mime_type || 'audio/wav',
    audioBase64: audio.data,
    title: script.label,
    subtitle: script.subtitle,
    sections: script.sections,
    transcript,
  };
}

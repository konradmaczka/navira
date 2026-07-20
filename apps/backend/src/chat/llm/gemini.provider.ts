import { Injectable } from '@nestjs/common';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';

@Injectable()
export class GeminiProvider {
  createModel(): ChatGoogleGenerativeAI {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured');
    }

    return new ChatGoogleGenerativeAI({
      model: process.env.GEMINI_MODEL ?? 'gemini-2.0-flash',
      apiKey,
      streaming: true,
    });
  }
}

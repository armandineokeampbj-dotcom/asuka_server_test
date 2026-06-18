// Stub declarations for optional packages not yet installed.
// These services (cloudinary, supabase, PDF processing) are planned but not active.

declare module 'pdf-parse' {
  function pdfParse(dataBuffer: Buffer, options?: Record<string, any>): Promise<{ text: string; numpages: number; info: any }>;
  export = pdfParse;
}

declare module 'mammoth' {
  export function extractRawText(options: { buffer: Buffer }): Promise<{ value: string; messages: any[] }>;
  export function convertToHtml(options: { buffer: Buffer }): Promise<{ value: string; messages: any[] }>;
}

declare module 'cloudinary' {
  export const v2: {
    config(opts: Record<string, any>): void;
    uploader: {
      upload_stream(options: Record<string, any>, callback: (error: any, result: any) => void): any;
    };
  };
}

declare module 'pdfkit' {
  class PDFDocument {
    constructor(options?: Record<string, any>);
    pipe(dest: any): this;
    end(): void;
    on(event: string, cb: (...args: any[]) => void): this;
    fontSize(size: number): this;
    font(src: string): this;
    text(str: string, options?: Record<string, any>): this;
    moveDown(lines?: number): this;
    addPage(): this;
  }
  export = PDFDocument;
}

declare module '@supabase/supabase-js' {
  export function createClient(url: string, key: string): any;
  export type SupabaseClient = any;
}

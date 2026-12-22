export const ATTACHMENT_LIMITS = {
  maxPerMessage: 10,
  maxImageBytes: 20 * 1024 * 1024,
  maxDocumentBytes: 25 * 1024 * 1024,
  maxImageDimension: 1600,
  webpQuality: 85,
  thumbSize: 80,
  maxExtractedChars: 200_000,
  maxFilenameLength: 255,
  maxMultipartOverheadBytes: 5 * 1024 * 1024,
  minFramesPerVideo: 4,
  maxFramesPerVideo: 24,
  defaultFramesPerVideo: 12,
  maxFrameDimension: 1280,
  frameJpegQuality: 0.8,
} as const;

export const ALLOWED_IMAGE_EXTENSIONS = [
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
] as const;

export const ALLOWED_IMAGE_MIMES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;

export const ALLOWED_VIDEO_EXTENSIONS = [".mp4", ".webm", ".mov"] as const;

export const ALLOWED_VIDEO_MIMES = [
  "video/mp4",
  "video/webm",
  "video/quicktime",
] as const;

export const ALLOWED_DOCUMENT_EXTENSIONS = [
  ".pdf",
  ".html",
  ".htm",
  ".md",
  ".markdown",
  ".txt",
  ".json",
  ".csv",
] as const;

export const ALLOWED_TEXT_DOCUMENT_EXTENSIONS = [
  ".md",
  ".markdown",
  ".txt",
  ".json",
  ".csv",
] as const;

export const ALLOWED_HTML_EXTENSIONS = [".html", ".htm"] as const;

export type AttachmentKind = "image" | "document" | "frame";

export interface AttachmentSummary {
  id: string;
  project_id: string | null;
  message_id: string | null;
  kind: AttachmentKind;
  filename: string;
  mime: string;
  size_bytes: number;
  truncated: boolean;
  frame_group: string | null;
  frame_label: string | null;
  token_estimate: number;
  created_at: string;
  thumb_url: string | null;
}

export interface AttachmentResponse {
  attachment: AttachmentSummary;
}

export type ClientAttachmentStatus = "uploading" | "ready" | "error";

export interface ClientAttachmentItem {
  localId: string;
  id: string | null;
  kind: AttachmentKind;
  filename: string;
  sizeBytes: number;
  tokenEstimate: number;
  truncated: boolean;
  thumbUrl: string | null;
  frameGroup?: string | null;
  frameLabel?: string | null;
  status: ClientAttachmentStatus;
  error: string | null;
}

export const IMAGE_FILE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";
export const DOCUMENT_FILE_ACCEPT =
  ".md,.markdown,.txt,.html,.htm,.pdf,.json,.csv,text/markdown,text/plain,text/html,application/pdf,application/json,text/csv";
export const VIDEO_FILE_ACCEPT =
  ".mp4,.webm,.mov,video/mp4,video/webm,video/quicktime";

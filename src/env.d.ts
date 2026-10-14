/// <reference types="vite/client" />

interface PickerOptions {
  types?: { description?: string; accept: Record<string, string[]> }[];
  suggestedName?: string;
  multiple?: boolean;
}

interface Window {
  showOpenFilePicker(options?: PickerOptions): Promise<FileSystemFileHandle[]>;
  showSaveFilePicker(options?: PickerOptions): Promise<FileSystemFileHandle>;
}

interface FileSystemFileHandle {
  createWritable(): Promise<{ write(data: BlobPart): Promise<void>; close(): Promise<void> }>;
}

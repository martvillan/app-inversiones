declare const __FECHA_COMPILACION__: string

// File System Access API (no está completa en los tipos de TypeScript).
interface FileSystemHandlePermissionDescriptor {
  mode?: 'read' | 'readwrite'
}
interface FileSystemHandle {
  queryPermission?(d?: FileSystemHandlePermissionDescriptor): Promise<PermissionState>
  requestPermission?(d?: FileSystemHandlePermissionDescriptor): Promise<PermissionState>
}
interface OpenFilePickerOptions {
  multiple?: boolean
  excludeAcceptAllOption?: boolean
  id?: string
  types?: { description?: string; accept: Record<string, string[]> }[]
}
interface Window {
  showOpenFilePicker?(o?: OpenFilePickerOptions): Promise<FileSystemFileHandle[]>
}
interface SaveFilePickerOptions {
  suggestedName?: string
  excludeAcceptAllOption?: boolean
  id?: string
  types?: { description?: string; accept: Record<string, string[]> }[]
}
interface Window {
  showSaveFilePicker?(o?: SaveFilePickerOptions): Promise<FileSystemFileHandle>
}

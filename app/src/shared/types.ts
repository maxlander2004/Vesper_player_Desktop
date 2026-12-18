import type { SubtitleSource } from './subtitles';

export type QualityLabel = 'Auto' | '320p' | '360p' | '480p' | '720p' | '1080p' | '1440p' | '2160p';

export interface StreamQuality {
  label: string;
  url: string;
  headers?: Record<string, string>;
  height?: number;
}

export interface StreamPayload {
  url: string;
  streams?: any[];
  headers?: Record<string, string>;
  streamType?: string;
  lang?: string;
  quality?: string;
  defaultQuality?: string;
  qualities?: StreamQuality[];
  subtitles?: any[];
  servers?: any[];
  intro?: any;
  outro?: any;
}

export interface MediaCard {
  id: string;
  href: string;
  title: string;
  image?: string;
  poster?: string;
  year?: number;
  malId?: number;
  anilistId?: number;
  sourceModule?: string;
  type?: 'movie' | 'series';
}

export interface MediaDetails {
  id: string;
  href: string;
  title: string;
  name?: string;
  image?: string;
  poster?: string;
  backdrop?: string;
  description?: string;
  synopsis?: string;
  genres?: string[];
  year?: number;
  status?: string;
  episodes?: number;
  runtime?: number;
  malId?: number;
  anilistId?: number;
  sourceModule?: string;
  type?: 'movie' | 'series';
}

export interface Episode {
  id: string;
  href: string;
  number: number;
  episodeNumber?: number;
  title: string;
  thumbnail?: string;
  duration?: number;
  synopsis?: string;
  watched?: boolean;
  progress?: number;
}

export interface ModuleInfo {
  moduleId: string;
  name: string;
  version: string;
  contentType: string;
  enabled: boolean;
  status: 'active' | 'update-available' | 'kept' | 'incompatible' | 'checksum-mismatch' | 'disabled' | 'not-installed';
  installedVersion?: string;
  packageUrl?: string;
  sha256?: string;
  changelog?: string[];
  presentation?: any;
  config?: any;
}

export interface RepositoryInfo {
  url: string;
  repositoryId: string;
  name: string;
  enabled: boolean;
  bundleVersion?: number;
  minAppVersion?: string;
}

export interface DownloadItem {
  id: string;
  title: string;
  episodeInfo?: string;
  sourceModule?: string;
  quality: string;
  url: string;
  headers?: Record<string, string>;
  destination: string;
  filename: string;
  totalBytes: number;
  downloadedBytes: number;
  status: 'queued' | 'downloading' | 'paused' | 'completed' | 'failed' | 'cancelled';
  speed: number;
  eta: number;
  error?: string;
  createdAt: number;
  attempts?: number;
  mediaId?: string;
  mediaType?: 'movie' | 'series';
  image?: string;
  poster?: string;
  season?: number;
  episode?: number;
  episodeHref?: string;
  lang?: string;
  segmentsDone?: number;
  segmentsTotal?: number;
  subtitles?: SubtitleSource[];
  subtitleLabels?: string[];
  subtitleWarning?: string;
}

export interface WatchProgress {
  mediaId: string;
  mediaType: 'movie' | 'series';
  position: number;
  duration: number;
  completed: boolean;
  updatedAt: number;
  episodeId?: string;
  season?: number;
  episode?: number;
  sourceModule?: string;
}

export interface Settings {
  repositories: string[];
  defaultRepository: string;
  autoCheckUpdates: boolean;
  checksumVerification: boolean;
  defaultStreamingQuality: string;
  minQualityFloor: string;
  autoPlayNext: boolean;
  defaultPlaybackSpeed: number;
  seekStep: number;
  resumeFromLast: boolean;
  downloadDir: string;
  namingTemplate: string;
  defaultDownloadQuality: string;
  downloadFallback: 'closest' | 'lowest' | 'cancel';
  maxConcurrentDownloads: number;
  downloadSpeedLimit: number; // 0 = unlimited (KB/s)
  theme: 'dark' | 'light';
  cardDensity: 'compact' | 'spacious';
  hardwareAcceleration: boolean;
  launchToTray: boolean;
  shortcuts: Record<string, string>;
  showAdultTitles: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  repositories: ['https://github.com/kas021/Synthetiq-Modules.git'],
  defaultRepository: 'https://github.com/kas021/Synthetiq-Modules.git',
  autoCheckUpdates: true,
  checksumVerification: true,
  defaultStreamingQuality: 'Auto',
  minQualityFloor: '320p',
  autoPlayNext: true,
  defaultPlaybackSpeed: 1,
  seekStep: 10,
  resumeFromLast: true,
  downloadDir: '',
  namingTemplate: '{Title} ({Year}) [{Quality}]',
  defaultDownloadQuality: '720p',
  downloadFallback: 'closest',
  maxConcurrentDownloads: 3,
  downloadSpeedLimit: 0,
  theme: 'dark',
  cardDensity: 'spacious',
  hardwareAcceleration: true,
  launchToTray: false,
  shortcuts: {},
  showAdultTitles: true,
};

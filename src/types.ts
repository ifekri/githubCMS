export type Status = 'draft' | 'published';
export type Language = 'en' | 'fa';

export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
  created_at?: string;
}

export interface Post {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  category_id: string | null;
  tags: string[];
  status: Status;
  featured_image: string;
  author_id: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

export interface Page {
  id: string;
  title: string;
  slug: string;
  content: string;
  status: Status;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export type MediaStatus = 'pending' | 'ready' | 'failed';

export interface MediaItem {
  id: string;
  filename: string;
  alt: string;
  status: MediaStatus;
  content_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  url: string;
  error: string;
  created_at: string;
  updated_at: string;
}

export interface Settings {
  id: number;
  language: Language;
  site_title: string;
  tagline: string;
  description: string;
  footer_text: string;
  site_url: string;
  og_image: string;
  keywords: string;
  google_verification: string;
  bing_verification: string;
  updated_at: string;
}

export interface ListResponse<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface PostInput {
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  category_id: string | null;
  tags: string[];
  status: Status;
  featured_image: string;
}

export interface PageInput {
  title: string;
  slug: string;
  content: string;
  status: Status;
}

export interface CategoryInput {
  name: string;
  slug: string;
  description: string;
}

export type CollectionName = 'posts' | 'pages' | 'categories';

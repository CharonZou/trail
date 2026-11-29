/**
 * Knowledge base wire types (schema v29).
 *
 * These mirror the `knowledge.*` RPC results exactly; the desktop renders them
 * without re-deriving counts or status.
 */

export type KnowledgeLibrary = {
  id: string;
  name: string;
  description: string;
  embeddingProviderId: string | null;
  embeddingModel: string | null;
  semanticEnabled: boolean;
  /** Ready (searchable) documents. */
  documentCount: number;
  /** Every document row, including failed imports. */
  documentTotal: number;
  failedDocumentCount: number;
  /** Ready documents whose chunks have no vector yet. */
  vectorPendingDocumentCount: number;
  chunkCount: number;
  embeddedChunkCount: number;
  createdAt: string;
  updatedAt: string;
};

export type KnowledgeActivityAction =
  | "base.create"
  | "base.delete"
  | "doc.upload"
  | "doc.manual"
  | "doc.save"
  | "doc.delete"
  | "index.run"
  | "search"
  | "ask";

export type KnowledgeActivity = {
  id: number;
  libraryId: string | null;
  documentId: string | null;
  action: KnowledgeActivityAction | string;
  title: string;
  createdAt: string;
};

export type KnowledgeActivityListResult = {
  activities: KnowledgeActivity[];
};

export type KnowledgeTrendPoint = {
  /** Local calendar day, `YYYY-MM-DD`. */
  day: string;
  searches: number;
};

export type KnowledgeActivityTrendResult = {
  days: number;
  points: KnowledgeTrendPoint[];
};

export type KnowledgeDocumentStatus = "ready" | "failed";

/**
 * `legacy` rows predate schema v30 and have no stored body; host-core backfills
 * them the first time the reader asks for their content.
 */
export type KnowledgeDocumentContentState = "legacy" | "ready" | "failed";

/** Drives reader affordances: only `markdown` and `text` are editable. */
export type KnowledgeDocumentContentKind =
  | "markdown"
  | "text"
  | "pdf-text"
  | "office-text";

export type KnowledgeDocument = {
  id: string;
  libraryId: string;
  title: string;
  sourcePath: string | null;
  mediaType: string;
  byteSize: number;
  status: KnowledgeDocumentStatus;
  errorCode: string | null;
  errorMessage: string | null;
  chunkCount: number;
  contentState: KnowledgeDocumentContentState;
  contentKind: KnowledgeDocumentContentKind;
  /** Characters in the stored body, so the reader need not load it to show size. */
  charCount: number;
  createdAt: string;
  updatedAt: string;
};

/** Result of `knowledge.getDocumentContent`. */
export type KnowledgeDocumentContent = {
  document: KnowledgeDocument;
  content: string;
  contentKind: KnowledgeDocumentContentKind;
  contentState: KnowledgeDocumentContentState;
  /** The stored body exceeded the reader cap and was clipped for display. */
  truncated: boolean;
};

export type KnowledgeSearchMode = "hybrid" | "keyword" | "semantic";

/** One extracted chunk, returned only by `knowledge.getDocument`. */
export type KnowledgeDocumentChunk = {
  ordinal: number;
  text: string;
  charCount: number;
  /** False until an index pass has written a vector for this chunk. */
  embedded: boolean;
};

export type KnowledgeDocumentPreview = {
  document: KnowledgeDocument;
  chunks: KnowledgeDocumentChunk[];
  /** True when the server capped the returned chunks for a large source. */
  truncated: boolean;
};

export type KnowledgeSearchHit = {
  documentId: string;
  documentTitle: string;
  sourcePath: string | null;
  chunkOrdinal: number;
  snippet: string;
  score: number;
};

export type KnowledgeSearchResult = {
  query: string;
  mode: KnowledgeSearchMode;
  /** Semantic or hybrid fell back to keyword results. */
  degraded: boolean;
  hits: KnowledgeSearchHit[];
};

export type KnowledgeImportStatus = "ready" | "duplicate" | "failed";

export type KnowledgeImportOutcome = {
  path: string;
  documentId: string | null;
  status: KnowledgeImportStatus;
  errorCode: string | null;
  errorMessage: string | null;
  chunkCount: number;
};

export type KnowledgeImportFilesResult = {
  outcomes: KnowledgeImportOutcome[];
};

export type KnowledgeIndexResult = {
  embedded: number;
  remaining: number;
  providerId: string;
  model: string;
};

export type KnowledgeCreateLibraryInput = {
  name: string;
  description?: string;
  embeddingProviderId?: string | null;
  embeddingModel?: string | null;
  semanticEnabled?: boolean;
};

export type KnowledgeUpdateLibraryInput = {
  id: string;
  name?: string;
  description?: string;
  embeddingProviderId?: string | null;
  embeddingModel?: string | null;
  semanticEnabled?: boolean;
};

export type KnowledgeSearchInput = {
  query: string;
  libraryId?: string;
  mode?: KnowledgeSearchMode;
  limit?: number;
};

/** One Markdown heading inside a wiki document entry. */
export type KnowledgeWikiHeading = {
  level: number;
  text: string;
};

export type KnowledgeWikiDocument = {
  documentId: string;
  title: string;
  headings: KnowledgeWikiHeading[];
};

/**
 * A folder page of the derived wiki. Pages are recomputed from stored bodies
 * on every read, so editing a document changes the wiki without a rebuild.
 */
export type KnowledgeWikiPage = {
  slug: string;
  /** Empty for the library-root page; the UI labels that one. */
  title: string;
  folder: string;
  documentCount: number;
  documents: KnowledgeWikiDocument[];
};

export type KnowledgeWikiResult = {
  pages: KnowledgeWikiPage[];
  documentTotal: number;
};

export type KnowledgeGraphNodeKind = "document" | "folder";

export type KnowledgeGraphNode = {
  id: string;
  kind: KnowledgeGraphNodeKind;
  title: string;
  folder: string;
  status: KnowledgeDocumentStatus | "ready";
  chunkCount: number;
  charCount: number;
};

/** `link` = Markdown reference between documents, `topic` = shared title term. */
export type KnowledgeGraphEdgeKind = "folder" | "link" | "topic";

export type KnowledgeGraphEdge = {
  source: string;
  target: string;
  kind: KnowledgeGraphEdgeKind;
  weight: number;
};

export type KnowledgeGraphResult = {
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
  /** The library exceeded the node cap; only the first slice is drawn. */
  truncated: boolean;
};

/** One retrieved passage the answer cites by its 1-based `index`. */
export type KnowledgeAskSource = {
  index: number;
  documentId: string;
  documentTitle: string;
  sourcePath: string | null;
  snippet: string;
};

export type KnowledgeAskInput = {
  libraryId: string;
  question: string;
  /** `providerId/modelId`; omitted means the default chat model. */
  modelKey?: string;
};

export type KnowledgeAskResult = {
  answer: string;
  modelKey: string;
  sources: KnowledgeAskSource[];
  /** Retrieval fell back to keyword-only, so citations may be thinner. */
  degraded: boolean;
};

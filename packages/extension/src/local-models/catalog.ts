export type ModelKind = "embedding" | "decision";

interface ModelSource {
  readonly label: string;
  readonly url: string;
}

interface ModelAsset {
  readonly id: string;
  readonly label: string;
  readonly recommended: boolean;
  readonly bytes: number;
  readonly sha256: string;
  readonly sources: readonly ModelSource[];
  readonly contextSize: number;
}

interface EmbeddingModel extends ModelAsset {
  readonly kind: "embedding";
  readonly dimensions: number;
  readonly pooling: "cls" | "last";
  readonly queryPrefix: string;
}

interface DecisionModel extends ModelAsset {
  readonly kind: "decision";
}

export type LocalModel = EmbeddingModel | DecisionModel;

function modelSources(repo: string, file: string, hfRevision: string, modelScopeRevision?: string): ModelSource[] {
  const mirror = { label: "HF 镜像", url: `https://hf-mirror.com/${repo}/resolve/${hfRevision}/${file}` };
  if (!modelScopeRevision) return [mirror];
  return [
    { label: "魔搭社区", url: `https://modelscope.cn/models/${repo}/resolve/${modelScopeRevision}/${file}` },
    mirror,
  ];
}

export const EMBEDDING_MODELS: readonly EmbeddingModel[] = [
  {
    kind: "embedding",
    id: "qwen3-embedding-0.6b-q4-k-m",
    label: "Qwen3-Embedding-0.6B",
    recommended: true,
    bytes: 394_704_832,
    sha256: "c608745221a03d45ee7328aab5ae180ef5db54c9a47eda43ef05f73156ba824b",
    sources: modelSources(
      "dengcao/Qwen3-Embedding-0.6B-GGUF", "Qwen3-Embedding-0.6B-q4_k_m.gguf",
      "b29e087ae1e1938521eca4681efefb86049fa086", "a3f06b5fdecfc76e7fc449b30fce783620741a62",
    ),
    contextSize: 2048,
    dimensions: 1024,
    pooling: "last",
    queryPrefix: "Instruct: Given a query about a novel, retrieve relevant scenes, characters, and setting details.\nQuery: ",
  },
  {
    kind: "embedding",
    id: "bge-small-zh-v1.5-q4-k-m",
    label: "BGE-small-zh-v1.5",
    recommended: false,
    bytes: 15_448_256,
    sha256: "0c17cc6ed7ec697db6768c2db6dd22c4e816a12c68ed14ff4d764927338532f8",
    sources: modelSources("CompendiumLabs/bge-small-zh-v1.5-gguf", "bge-small-zh-v1.5-q4_k_m.gguf", "5bf683e6a1bd454bbb60ba051088c50731d63fcb"),
    contextSize: 512,
    dimensions: 512,
    pooling: "cls",
    queryPrefix: "为这个句子生成表示以用于检索相关文章：",
  },
];

export const DECISION_MODELS: readonly DecisionModel[] = [
  {
    kind: "decision",
    id: "qwen3.5-0.8b-q4-k-m",
    label: "Qwen3.5-0.8B",
    recommended: true,
    bytes: 532_517_120,
    sha256: "bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517",
    sources: modelSources(
      "unsloth/Qwen3.5-0.8B-GGUF", "Qwen3.5-0.8B-Q4_K_M.gguf",
      "ed4bdcdbcce9f095bb49e8759176c64e45fa294b", "88467eb7c8e3b6e7894c794f373050d4dbc6ae8a",
    ),
    contextSize: 4096,
  },
];

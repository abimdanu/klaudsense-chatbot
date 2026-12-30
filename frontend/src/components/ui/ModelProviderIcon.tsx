import { Cpu } from "lucide-react";

type VendorKey =
  | "anthropic"
  | "amazon"
  | "openai"
  | "zhipu"
  | "google"
  | "meta"
  | "mistral"
  | "deepseek"
  | "qwen"
  | "grok"
  | "minimax"
  | "moonshot"
  | "unknown";

interface ModelProviderIconProps {
  vendor?: string | null;
  modelId?: string | null;
  size?: "sm" | "md";
  className?: string;
}

interface VendorAsset {
  src: string;
  frameClass: string;
}

const VENDOR_ASSETS: Record<Exclude<VendorKey, "unknown">, VendorAsset> = {
  anthropic: {
    src: "/vendors/claude.svg",
    frameClass: "border-white/[0.08] bg-[#161B28]",
  },
  amazon: {
    src: "/vendors/amazon.svg",
    frameClass: "border-white/20 bg-white/95",
  },
  openai: {
    src: "/vendors/openai.svg",
    frameClass: "border-white/[0.08] bg-[#161B28]",
  },
  zhipu: {
    src: "/vendors/zai.svg",
    frameClass: "border-white/20 bg-white/95",
  },
  google: {
    src: "/vendors/gemini.svg",
    frameClass: "border-white/[0.08] bg-[#161B28]",
  },
  meta: {
    src: "/vendors/meta.svg",
    frameClass: "border-white/[0.08] bg-[#161B28]",
  },
  mistral: {
    src: "/vendors/mistral.svg",
    frameClass: "border-white/[0.08] bg-[#161B28]",
  },
  deepseek: {
    src: "/vendors/deepseek.svg",
    frameClass: "border-white/[0.08] bg-[#161B28]",
  },
  qwen: {
    src: "/vendors/qwen.svg",
    frameClass: "border-white/[0.08] bg-[#161B28]",
  },
  grok: {
    src: "/vendors/grok.svg",
    frameClass: "border-white/[0.08] bg-black",
  },
  minimax: {
    src: "/vendors/minimax.svg",
    frameClass: "border-white/[0.08] bg-[#161B28]",
  },
  moonshot: {
    src: "/vendors/moonshot.svg",
    frameClass: "border-white/[0.08] bg-[#161B28]",
  },
};

const OPENAI_MODEL_TOKEN_RE = /(?:^|[^a-z0-9])o[134](?:$|[^a-z0-9])/;

function matchVendorKey(value: string): VendorKey | null {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized.includes("anthropic") || normalized.includes("claude")) {
    return "anthropic";
  }
  if (
    normalized.includes("amazon") ||
    normalized.includes("aws") ||
    normalized.includes("nova") ||
    normalized.includes("ergo") ||
    normalized.includes("titan")
  ) {
    return "amazon";
  }
  if (
    normalized.includes("openai") ||
    normalized.includes("gpt") ||
    OPENAI_MODEL_TOKEN_RE.test(normalized)
  ) {
    return "openai";
  }
  if (
    normalized.includes("zhipu") ||
    normalized.includes("glm") ||
    normalized.includes("z.ai") ||
    normalized.includes("zai")
  ) {
    return "zhipu";
  }
  if (normalized.includes("google") || normalized.includes("gemini")) {
    return "google";
  }
  if (normalized.includes("meta") || normalized.includes("llama")) {
    return "meta";
  }
  if (normalized.includes("mistral")) {
    return "mistral";
  }
  if (normalized.includes("deepseek")) {
    return "deepseek";
  }
  if (normalized.includes("qwen") || normalized.includes("alibaba")) {
    return "qwen";
  }
  if (
    normalized.includes("xai") ||
    normalized.includes("x.ai") ||
    normalized.includes("grok")
  ) {
    return "grok";
  }
  if (normalized.includes("minimax")) {
    return "minimax";
  }
  if (normalized.includes("moonshot") || normalized.includes("kimi")) {
    return "moonshot";
  }
  return null;
}

function resolveVendor(vendor?: string | null, modelId?: string | null): VendorKey {
  if (vendor) {
    const fromVendor = matchVendorKey(vendor);
    if (fromVendor) return fromVendor;
  }
  if (modelId) {
    const fromModel = matchVendorKey(modelId);
    if (fromModel) return fromModel;
  }
  return "unknown";
}

export function ModelProviderIcon({
  vendor,
  modelId,
  size = "sm",
  className = "",
}: ModelProviderIconProps) {
  const vendorKey = resolveVendor(vendor, modelId);
  const sizeClass = size === "md" ? "h-6 w-6 rounded-md" : "h-5 w-5 rounded";
  const mdGlyphClass = size === "md" ? "h-4 w-4" : "h-3.5 w-3.5";

  if (vendorKey === "unknown") {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center border border-white/[0.08] bg-[#161B28] ${sizeClass} ${className}`}
        aria-hidden="true"
      >
        <Cpu className={`${mdGlyphClass} text-ink-muted`} strokeWidth={1.6} aria-hidden="true" />
      </span>
    );
  }

  const asset = VENDOR_ASSETS[vendorKey];
  const isLightBacked = vendorKey === "amazon" || vendorKey === "zhipu";
  const isFullBleed = isLightBacked || vendorKey === "grok";
  const isInvertedMono = vendorKey === "openai" || vendorKey === "moonshot";
  const imgSizeClass = isFullBleed ? "h-full w-full" : mdGlyphClass;
  const imgClass = isInvertedMono
    ? `${imgSizeClass} invert opacity-90`
    : imgSizeClass;
  const paddingClass = isLightBacked ? "p-[2px]" : "";

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden border ${asset.frameClass} ${sizeClass} ${paddingClass} ${className}`}
      aria-hidden="true"
    >
      <img
        src={asset.src}
        alt=""
        aria-hidden="true"
        className={`${imgClass} object-contain`}
      />
    </span>
  );
}

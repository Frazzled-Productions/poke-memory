import { render } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { PICKER_SPRITE_SIZE, PRACTICE_SPRITE_SIZE } from "@/lib/sprites/sizes";

const { mockWarmDecodeSprites } = vi.hoisted(() => ({
  mockWarmDecodeSprites: vi.fn(),
}));

vi.mock("next/image", () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img {...props} />
  ),
}));

vi.mock("@/lib/sprites/decode", () => ({
  warmDecodeSprites: (...args: unknown[]) => mockWarmDecodeSprites(...args),
}));

import { SpritePreloader } from "@/components/sprites/SpritePreloader";

describe("SpritePreloader", () => {
  beforeEach(() => {
    mockWarmDecodeSprites.mockClear();
  });

  it("renders eager hidden images and proactively warms GPU decode for both flip and picker sizes", () => {
    const { container } = render(
      <SpritePreloader
        urls={["/sprites/pokemon/25.png", "/sprites/pokemon/25.png", ""]}
        sizedUrls={[
          { src: "/sprites/pokemon/1.png", width: PICKER_SPRITE_SIZE },
          { src: "", width: PICKER_SPRITE_SIZE },
        ]}
      />,
    );

    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(2);
    expect(imgs[0]).toHaveAttribute("loading", "eager");
    expect(imgs[0]).toHaveAttribute("width", String(PRACTICE_SPRITE_SIZE));
    expect(imgs[1]).toHaveAttribute("width", String(PICKER_SPRITE_SIZE));

    expect(mockWarmDecodeSprites).toHaveBeenCalledTimes(1);
    expect(mockWarmDecodeSprites).toHaveBeenCalledWith([
      { src: "/sprites/pokemon/25.png", width: PRACTICE_SPRITE_SIZE },
      { src: "/sprites/pokemon/1.png", width: PICKER_SPRITE_SIZE },
    ]);
  });

  it("does not call warmDecodeSprites when no valid URLs are provided", () => {
    render(<SpritePreloader urls={[]} sizedUrls={[]} />);
    expect(mockWarmDecodeSprites).not.toHaveBeenCalled();
  });
});

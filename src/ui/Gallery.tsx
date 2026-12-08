import { GalleryControls } from './GalleryControls';
import { GalleryData } from './GalleryData';
import { GalleryMatrix } from './GalleryMatrix';

/** Dev-only page at `/__ui` for reviewing the kit in one place. */
export function Gallery() {
  return (
    <div className="h-full overflow-auto p-3">
      <h1 className="mb-3 text-xl font-semibold">UI kit gallery</h1>
      <div className="grid grid-cols-2 items-start gap-3">
        <div className="flex flex-col gap-3">
          <GalleryMatrix />
          <GalleryControls />
        </div>
        <GalleryData />
      </div>
    </div>
  );
}

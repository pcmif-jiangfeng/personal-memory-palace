"use client";

import { useState } from "react";
import { copy } from "@/i18n/zh-CN";

export function StoryPhoto({
  museumId,
  photos,
  initialQuestion,
}: {
  initialQuestion: number;
  museumId: string;
  photos: { id: string; src: string }[];
}) {
  const [index, setIndex] = useState(0);
  const [question, setQuestion] = useState(initialQuestion);
  const nextQuestion = () => setQuestion((n) => (n + 1) % copy.gallery.storyQuestions.length);
  const [skipped, setSkipped] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const choices = photos.filter((photo) => !failed.includes(photo.id));
  if (skipped || !choices.length) return null;
  const current = index % choices.length;
  const photo = choices[current];
  const query = new URLSearchParams({ museumId, photos: photo.id, prompt: String(question) });

  return (
    <section className="story-photo section-shell" aria-labelledby="story-photo-title">
      <div className="story-print">
        <img
          key={photo.id}
          src={photo.src}
          loading="lazy"
          alt="尚未写进记忆的照片"
          onError={() => setFailed((ids) => [...ids, photo.id])}
        />
      </div>
      <div>
        <h2 className="eyebrow" id="story-photo-title">
          {copy.gallery.storyPhotos}
        </h2>
        <p className="story-question" aria-live="polite">
          {copy.gallery.storyQuestions[question]}
        </p>
        <div className="story-actions">
          <a className="button-primary" href={`/memories/new?${query}`}>
            {copy.gallery.writeStory}
          </a>
          <button type="button" className="text-button" onClick={nextQuestion}>
            {copy.gallery.nextQuestion}
          </button>
          {choices.length > 1 && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setIndex((current + 1) % choices.length);
                nextQuestion();
              }}
            >
              {copy.gallery.nextPhoto}
            </button>
          )}
          <button type="button" className="text-button" onClick={() => setSkipped(true)}>
            {copy.gallery.skipPhoto}
          </button>
        </div>
      </div>
    </section>
  );
}

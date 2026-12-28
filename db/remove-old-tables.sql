-- Deletes the tables FinderApp used until 28 Dec 2026 (the new ones are in the schema "finder").
-- THIS CANNOT BE UNDONE: all Amazon results, AI answers, typed changes and brand checks made before that day are gone.
-- First make a backup in Neon (Branches > New branch), then paste this in Neon's SQL Editor and press Run.
drop table if exists public.checked_products, public.seller_checks, public.listing_overrides, public.price_checks, public.added_matches,
  public.brand_reviews, public.product_weights, public.supplier_photos, public.offer_images, public.uploaded_files, public.column_choices,
  public.ai_reads, public.ai_usage, public.ext_log, public.regal_lookups;

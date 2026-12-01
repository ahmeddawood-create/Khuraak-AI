-- ============================================================================
-- Khuraak AI — Pakistani AI Nutrition & Meal-Planning Schema
-- Run this in your Supabase SQL Editor.
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. User Profile, Macro/Micro Targets & Long-Term Taste Memory
create table if not exists profiles (
  id uuid primary key,
  display_name text default 'Guest Builder',
  daily_calorie_target int default 2000,
  daily_protein_g int default 90,
  daily_carbs_g int default 230,
  daily_fat_g int default 65,
  -- Key Desi Micronutrient Targets
  daily_fiber_g int default 28,
  daily_iron_mg numeric default 14,
  daily_calcium_mg numeric default 1000,
  daily_vit_d_mcg numeric default 15,
  -- Long-term constraints (e.g., ["no beef", "home-cooked preferred"])
  dietary_constraints jsonb default '[]'::jsonb,
  created_at timestamptz default now()
);

-- 2. Logged Meals (Summary Totals for fast Heatmap queries)
create table if not exists meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete cascade not null,
  meal_type text check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack')) not null,
  logged_at timestamptz default now() not null,
  input_mode text check (input_mode in ('photo', 'text', 'voice', 'quick_relog')) not null,
  raw_input text,
  image_url text,
  clarifier_answers jsonb default '{}'::jsonb,
  -- Aggregated Totals
  total_calories numeric default 0,
  total_protein_g numeric default 0,
  total_carbs_g numeric default 0,
  total_fat_g numeric default 0,
  total_fiber_g numeric default 0,
  total_iron_mg numeric default 0,
  total_calcium_mg numeric default 0,
  total_vit_d_mcg numeric default 0,
  created_at timestamptz default now()
);

create index if not exists idx_meals_user_logged_at on meals(user_id, logged_at desc);

-- 3. Itemized Breakdown (Built for inline sliders & AI transparency)
create table if not exists meal_items (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid references meals(id) on delete cascade not null,
  item_name text not null,
  portion_label text not null,
  multiplier numeric default 1.0,
  calories numeric not null,
  protein_g numeric default 0,
  carbs_g numeric default 0,
  fat_g numeric default 0,
  fiber_g numeric default 0,
  iron_mg numeric default 0,
  calcium_mg numeric default 0,
  vit_d_mcg numeric default 0,
  confidence numeric default 0.85
);

create index if not exists idx_meal_items_meal_id on meal_items(meal_id);

-- 4. Weekly Meal Plans ("Ghar Ka Khana" mode + PKR Grocery List)
create table if not exists weekly_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete cascade not null,
  week_start date not null,
  budget_pkr int,
  cooking_days_per_week int default 4,
  qa_preferences jsonb default '{}'::jsonb,
  grocery_list jsonb default '[]'::jsonb,
  created_at timestamptz default now()
);

-- 5. Individual Slots in the Weekly Plan (Enables 1-click Smart Swap)
create table if not exists planned_meals (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid references weekly_plans(id) on delete cascade not null,
  day_index int check (day_index between 0 and 6) not null,
  meal_type text check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack')) not null,
  dish_name text not null,
  is_leftover boolean default false,
  reason text,
  est_calories numeric default 0,
  est_protein_g numeric default 0,
  est_iron_mg numeric default 0
);

create index if not exists idx_planned_meals_plan_id on planned_meals(plan_id);

-- ============================================================================
-- Storage Bucket for Meal Photos (run if using Supabase Storage)
-- ============================================================================
insert into storage.buckets (id, name, public)
values ('meal-images', 'meal-images', true)
on conflict (id) do nothing;

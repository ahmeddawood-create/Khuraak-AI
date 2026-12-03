from typing import Optional
from google.genai import types
from app.agents import generate_content_with_retry, get_genai_client, validate_gemini_json
from app.config import get_settings
from app.schemas import MealAnalyzeResponse

MEAL_ANALYZER_SYSTEM_PROMPT = """
You are a Pakistani & South Asian clinical nutritionist AI.
Analyze the user's meal from text (English, Urdu, or Roman Urdu), an image, or a voice note.
Rules:
1. Break the meal down into realistic individual items (e.g. "Daal Masoor", "Whole Wheat Roti", "Cooking Oil / Ghee", "Doodh Patti Chai").
2. Estimate calories, protein_g, carbs_g, fat_g, fiber_g, iron_mg, calcium_mg, vit_d_mcg, and a confidence score (0.0 to 1.0) per item.
3. Always account for hidden cooking oil/ghee in Pakistani salan/paratha/biryani if not explicitly specified.
4. Generate 1 or 2 concise "clarifier_questions" for ambiguous Pakistani variables (such as oil level: Light/Medium/Heavy, homemade vs restaurant, roti size: Small/Medium/Large, or chai sugar).
   Each option must include realistic calorie_delta, fat_delta_g, carbs_delta_g, protein_delta_g relative to your baseline estimate (baseline option should have 0 deltas).
5. Keep item names natural and familiar to Pakistani households.
6. If user dietary constraints or past eating patterns are provided, use them to set sensible default assumptions and mention any dietary constraint conflict or helpful tip in `notes`.
"""


def analyze_meal_multimodal(
    text_input: Optional[str] = None,
    image_bytes: Optional[bytes] = None,
    image_mime: Optional[str] = None,
    audio_bytes: Optional[bytes] = None,
    audio_mime: Optional[str] = None,
    dietary_constraints: Optional[list[str]] = None,
    recent_dishes: Optional[list[str]] = None,
) -> MealAnalyzeResponse:
    parts: list[types.Part | str] = []
    if dietary_constraints or recent_dishes:
        context_lines = ["User context (taste memory & constraints):"]
        if dietary_constraints:
            context_lines.append(f"- Dietary constraints: {', '.join(dietary_constraints)}")
        if recent_dishes:
            context_lines.append(f"- Recent meals logged: {', '.join(recent_dishes[:10])}")
        parts.append("\n".join(context_lines))
    if text_input:
        parts.append(f"Meal description: {text_input}")
    if image_bytes and image_mime:
        parts.append(types.Part.from_bytes(data=image_bytes, mime_type=image_mime))
    if audio_bytes and audio_mime:
        parts.append(
            "Transcribe this Urdu/Roman-Urdu/English meal voice note implicitly and analyze all food items mentioned:"
        )
        parts.append(types.Part.from_bytes(data=audio_bytes, mime_type=audio_mime))

    if not parts or (not text_input and not image_bytes and not audio_bytes):
        raise ValueError("At least one of text_input, image, or audio must be provided.")

    client = get_genai_client()
    settings = get_settings()

    response = generate_content_with_retry(
        client,
        model=settings.gemini_model,
        contents=parts,
        config=types.GenerateContentConfig(
            system_instruction=MEAL_ANALYZER_SYSTEM_PROMPT,
            response_mime_type="application/json",
            response_schema=MealAnalyzeResponse,
            temperature=0.2,
        ),
    )
    return validate_gemini_json(response, MealAnalyzeResponse)

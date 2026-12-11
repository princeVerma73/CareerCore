import os

from dotenv import load_dotenv
from langchain_google_genai import GoogleGenerativeAIEmbeddings

from backend.core.config import get_settings

load_dotenv()

EMBEDDING_DIMENSIONS = 768


def get_embeddings():
    settings = get_settings()
    return GoogleGenerativeAIEmbeddings(
        model=settings.embedding_model,
        output_dimensionality=EMBEDDING_DIMENSIONS,
    )
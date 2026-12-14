# WrongGPT

**An experimental AI assistant interface.**

WrongGPT is a static HTML/CSS/JavaScript project with a conversational interface and a locally generated response engine. It runs without an API key, backend, or external AI service. Responses are generated from templates and may be inaccurate or incomplete.

## Run locally

Open `index.html` in a browser.

## Deploy

This repository is configured for Render Static Sites. Set the publish directory to the repository root (`.`) and leave the build command empty.

## About the response engine

The current preview uses local response templates rather than a hosted language model. The interface is designed so the response engine can be replaced with a model-backed service later.
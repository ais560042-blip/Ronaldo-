export default {
  async fetch(request) {
    return new Response(
      "THE TANK AMBATUKAM server OK",
      {
        headers: {
          "Content-Type": "text/plain"
        }
      }
    );
  }
};

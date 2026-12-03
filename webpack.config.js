const path = require("path");
const CopyWebpackPlugin = require("copy-webpack-plugin");
const CssMinimizerPlugin = require("css-minimizer-webpack-plugin");
const HtmlMinimizerPlugin = require("html-minimizer-webpack-plugin");
const ImageMinimizerPlugin = require("image-minimizer-webpack-plugin");
const JsonMinimizerPlugin = require("json-minimizer-webpack-plugin");
const TerserPlugin = require("terser-webpack-plugin");
const { optimize: optimizeSvg } = require("svgo");

module.exports = {
  mode: "production",
  entry: {
    main: [
      "./static/sketch.js",
      "./static/track-interactions.js",
      "./static/site.js",
    ],
  },
  output: {
    path: path.resolve(__dirname, "dist"),
    filename: "static/[name].js",
    clean: true,
  },
  optimization: {
    minimize: true,
    minimizer: [
      new TerserPlugin({
        extractComments: false,
        terserOptions: {
          compress: {
            passes: 3,
            drop_console: true,
            drop_debugger: true,
            pure_getters: true,
            ecma: 2020,
          },
          mangle: true,
          format: {
            comments: false,
            ecma: 2020,
          },
        },
      }),
      new CssMinimizerPlugin({
        minimizerOptions: {
          preset: [
            "default",
            {
              discardComments: { removeAll: true },
            },
          ],
        },
      }),
      new HtmlMinimizerPlugin({
        minimizerOptions: {
          collapseBooleanAttributes: true,
          collapseWhitespace: true,
          conservativeCollapse: false,
          decodeEntities: true,
          html5: true,
          keepClosingSlash: true,
          minifyCSS: {
            level: 2,
          },
          minifyJS: true,
          minifyURLs: false,
          removeAttributeQuotes: true,
          removeComments: true,
          removeEmptyAttributes: false,
          removeRedundantAttributes: true,
          removeScriptTypeAttributes: true,
          removeStyleLinkTypeAttributes: true,
          sortAttributes: true,
          sortClassName: true,
          useShortDoctype: true,
        },
      })
    ],
  },
  plugins: [
    new CopyWebpackPlugin({
      patterns: [
        {
          from: "index.html",
          to: "index.html",
          info: { minimized: false },
          transform(content) {
            return content
              .toString()
              .replace(
                /<script src="static\/sketch\.js"><\/script>\s*<script src="static\/track-interactions\.js"><\/script>\s*<script src="static\/site\.js"><\/script>/,
                '<script src="static/main.js"></script>',
              )
              .replace(/<svg[\s\S]*?<\/svg>/gi, (svg) => {
                try {
                  return optimizeSvg(svg, {
                    multipass: true,
                    plugins: [
                      {
                        name: "preset-default",
                        params: {
                          overrides: {
                            cleanupIds: false,
                            convertPathData: { floatPrecision: 3 },
                            removeHiddenElems: false,
                            removeUnknownsAndDefaults: false,
                          },
                        },
                      },
                    ],
                  }).data;
                } catch {
                  return svg;
                }
              });
          },
        },
        {
          from: "static",
          to: "static",
          info: { minimized: false },
          globOptions: {
            ignore: ["**/*.js"],
          },
          transform(content, absoluteFrom) {
            if (absoluteFrom.endsWith(".webmanifest")) {
              return JSON.stringify(JSON.parse(content.toString()));
            }
            return content;
          },
        },
      ],
    }),
  ],
};

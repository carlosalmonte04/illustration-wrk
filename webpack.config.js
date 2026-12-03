const path = require("path");
const CssMinimizerPlugin = require("css-minimizer-webpack-plugin");
const HtmlMinimizerPlugin = require("html-minimizer-webpack-plugin");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const TerserPlugin = require("terser-webpack-plugin");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");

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
    filename: "static/[name].[contenthash].js",
    clean: true,
  },
  optimization: {
    realContentHash: false,
    minimize: true,
    minimizer: [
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
    ],
  },
  module: {
    rules: [
      {
        test: /\.png$|\.css$|\.webmanifest$/i,
        type: "asset/resource",
        generator: {
          filename: "static/[name].[contenthash][ext]",
        },
      },
      {
        test: /\.html$/i,
        loader: "html-loader",
      },
    ],
  },
  plugins: [
    new HtmlWebpackPlugin({
      template: "./index.html",
      minify: {
        collapseBooleanAttributes: true,
        collapseWhitespace: false,
        conservativeCollapse: false,
        decodeEntities: true,
        html5: true,
        keepClosingSlash: true,
        minifyCSS: { level: 2 },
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
    }),
  ],
};

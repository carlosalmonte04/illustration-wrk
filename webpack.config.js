const path = require("path");
const CopyWebpackPlugin = require("copy-webpack-plugin");
const CssMinimizerPlugin = require("css-minimizer-webpack-plugin");
const HtmlMinimizerPlugin = require("html-minimizer-webpack-plugin");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const TerserPlugin = require("terser-webpack-plugin");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");

const htmlMinify = {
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
};

module.exports = {
  mode: "production",
  entry: {},
  output: {
    path: path.resolve(__dirname, "dist"),
    filename: "static/[name].[contenthash].js",
    publicPath: "/",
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
        test: /\.(?:js|png|jpe?g|webp|ico|css|webmanifest)$/i,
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
      minify: htmlMinify,
    }),
    new HtmlWebpackPlugin({
      template: path.resolve(
        __dirname,
        "Lost in Translation — How Computers Understand Human Instructions_files/index.html",
      ),
      filename: "lost-in-translation/index.html",
      minify: htmlMinify,
    }),
    new CopyWebpackPlugin({
      patterns: [
        {
          from: path.resolve(
            __dirname,
            "Lost in Translation — How Computers Understand Human Instructions_files/images/android-chrome-192x192.png",
          ),
          to: "static/lost-in-translation/android-chrome-192x192.png",
        },
        {
          from: path.resolve(
            __dirname,
            "Lost in Translation — How Computers Understand Human Instructions_files/images/android-chrome-512x512.png",
          ),
          to: "static/lost-in-translation/android-chrome-512x512.png",
        },
        {
          from: path.resolve(
            __dirname,
            "Lost in Translation — How Computers Understand Human Instructions_files/images/line-background.webp",
          ),
          to: "lost-in-translation/images/line-background.webp",
        },
        {
          from: path.resolve(
            __dirname,
            "Lost in Translation — How Computers Understand Human Instructions_files/images/logo-trace.json",
          ),
          to: "lost-in-translation/images/logo-trace.json",
        },
      ],
    }),
  ],
};
